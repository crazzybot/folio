/**
 * useMarks.ts — The workspace's bookmarks and highlights, by document id,
 * and the changes the viewer and the Marks view make to them.
 *
 * Reloaded when the workspace changes and when marks change in another
 * window (desktop), or when the window regains focus (browser — the
 * desktop app or another tab may have changed them).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  addBookmark,
  addHighlight,
  deleteBookmark,
  deleteDocumentNote,
  deleteHighlight,
  deleteNoteReply,
  editNoteReply,
  fetchMarks,
  forgetMarks,
  markNoteSeen,
  relinkMarks,
  replyToNote,
  sendNotes,
  setDocumentNote,
  unsendNotes,
  updateHighlight,
} from "./api";
import type { NoteChanges } from "./dataSource";
import { findBookmark } from "./bookmarks";
import type {
  Bookmark,
  BookmarkHeading,
  DocumentNote,
  Highlight,
  HighlightColor,
  MissingMarks,
  NoteState,
  Round,
  SendDocument,
  NoteImage,
  SendMessage,
  SentRound,
  TextAnchor,
} from "./types";

// How long a failed change is reported in the status bar
const ERROR_SHOWN_MS = 6000;

/** One document's marks. */
export interface DocMarks {
  bookmarks: readonly Bookmark[];
  highlights: readonly Highlight[];
  /** The note on the document as a whole (document-notes.md); absent when there's none. */
  note?: DocumentNote;
  /** The latest rounds its notes were sent in; absent when none. */
  rounds?: readonly Round[];
}

export interface Marks {
  /** Marks by document id; documents without any are absent. */
  byDoc: ReadonlyMap<string, DocMarks>;
  /** Whether the marks have been read once: before, an empty `byDoc` says nothing. */
  loaded: boolean;
  /** Highlight a passage; resolves to the saved highlight, or null if it couldn't be saved. */
  add(docId: string, anchor: TextAnchor, color: HighlightColor, note?: string | null): Promise<Highlight | null>;
  recolor(docId: string, highlightId: string, color: HighlightColor): Promise<void>;
  /** Set or (with null / blank) remove a highlight's note. */
  setNote(docId: string, highlightId: string, note: string | null, images?: readonly NoteImage[]): Promise<void>;
  remove(docId: string, highlightId: string): Promise<void>;
  /**
   * A highlight's place in the review loop (docs/design/sending-notes.md):
   * its state, and `private` (true: Not for the agent, false: sent without a note,
   * null: the default).
   */
  setLoop(docId: string, highlightId: string, changes: { state?: NoteState; private?: boolean | null }): Promise<void>;
  /** Where a highlight's passage is now (placing-notes.md): saved quietly, as it isn't the user's change. */
  setSection(docId: string, highlightId: string, section: BookmarkHeading[]): Promise<void>;
  /** The agent's passage, found in the text: it becomes the highlight's quote (placing-notes.md). Saved quietly. */
  takePassage(docId: string, highlightId: string, replacement: Pick<TextAnchor, "quote" | "position">): Promise<void>;
  /** The same for the note on the document as a whole. */
  setDocumentNoteLoop(docId: string, changes: { state?: NoteState; private?: boolean | null }): Promise<void>;
  /**
   * Record a round of sent notes; with `markSent`, open ones become sent;
   * with `agent`, sent to the agents in a loop rather than copied. Resolves
   * to the round, or null if it failed.
   */
  send(docs: readonly SendDocument[], markSent: boolean, agent?: string | null, message?: SendMessage | null): Promise<SentRound | null>;
  /** Undo a round. */
  unsend(round: SentRound): Promise<void>;
  /**
   * Reply to a highlight's note (null: the document's note) as the user. The
   * note is open again, to go with the next round.
   */
  reply(docId: string, highlightId: string | null, text: string, choice?: number, images?: readonly NoteImage[]): Promise<void>;
  /** Change the user's latest reply to a note, while nobody has answered it. The note is open again. */
  editReply(docId: string, highlightId: string | null, replyId: string, text: string, choice?: number | null, images?: readonly NoteImage[]): Promise<void>;
  /** Delete the user's latest reply to a note, before it's sent. The note goes back to its state before it. */
  deleteReply(docId: string, highlightId: string | null, replyId: string): Promise<void>;
  /**
   * Record that the user saw a note's thread: its new replies are no longer
   * new. For the document's note, with the document's `status` then: a
   * status it reaches later is new.
   */
  markSeen(docId: string, highlightId: string | null, status?: string | null): Promise<void>;
  /** Bookmark the document (`heading` null) or a heading, or remove that bookmark. */
  toggleBookmark(docId: string, heading: BookmarkHeading | null): Promise<void>;
  /** Remove a bookmark by id (e.g. one whose heading is gone). */
  removeBookmark(docId: string, bookmarkId: string): Promise<void>;
  /** Set the note on the document as a whole; both parts empty removes it. */
  saveDocumentNote(docId: string, note: NoteChanges): Promise<void>;
  removeDocumentNote(docId: string): Promise<void>;
  /** Marks of files in the workspace that no longer exist. */
  missing: readonly MissingMarks[];
  /** Where the notes' screenshots are kept, for **Copy** to name them. */
  imagesFolder: string | undefined;
  /** Move a missing document's marks to `docId`. */
  relink(recordId: string, docId: string): Promise<void>;
  /** Delete a missing document's marks. */
  forget(recordId: string): Promise<void>;
  /** The last change that failed, briefly; null otherwise. */
  error: string | null;
}

const NO_MARKS: DocMarks = { bookmarks: [], highlights: [] };

/** `marks` with `note` as its document note (none for null). */
function withNote(marks: DocMarks, note: DocumentNote | null): DocMarks {
  const { note: _old, ...rest } = marks;
  return note === null ? rest : { ...rest, note };
}

export default function useMarks(): Marks {
  const [byDoc, setByDoc] = useState<ReadonlyMap<string, DocMarks>>(new Map());
  const [missing, setMissing] = useState<readonly MissingMarks[]>([]);
  const [imagesFolder, setImagesFolder] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  // Only the latest load may update state; an older one can finish late
  const generation = useRef(0);
  const reload = useCallback(() => {
    const current = ++generation.current;
    return fetchMarks()
      .then((listing) => {
        if (current !== generation.current) return;
        setByDoc(
          new Map(
            listing.documents.map((doc) => [
              doc.docId,
              {
                bookmarks: doc.bookmarks,
                highlights: doc.highlights,
                ...(doc.note === undefined ? {} : { note: doc.note }),
                ...(doc.rounds === undefined ? {} : { rounds: doc.rounds }),
              },
            ]),
          ),
        );
        setMissing(listing.missing);
        setImagesFolder(listing.imagesFolder);
        setLoaded(true);
      })
      .catch(() => {
        // Keep what's shown; the next change or focus retries
      });
  }, []);

  useEffect(() => {
    const load = () => void reload();
    load();
    const api = window.markdownApi;
    let unsubscribe: () => void;
    if (api) {
      const fromWorkspace = api.onWorkspaceChange(load);
      const fromMarks = api.marks.onChange(load);
      unsubscribe = () => {
        fromWorkspace();
        fromMarks();
      };
    } else {
      window.addEventListener("focus", load);
      unsubscribe = () => window.removeEventListener("focus", load);
    }
    return unsubscribe;
  }, [reload]);

  useEffect(() => {
    if (error === null) return;
    const timer = setTimeout(() => setError(null), ERROR_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [error]);

  /** Apply `change` to one document's marks. */
  const update = useCallback((docId: string, change: (marks: DocMarks) => DocMarks) => {
    setByDoc((prev) => {
      const next = new Map(prev);
      const marks = change(prev.get(docId) ?? NO_MARKS);
      if (marks.highlights.length === 0 && marks.bookmarks.length === 0 && marks.note === undefined) next.delete(docId);
      else next.set(docId, marks);
      return next;
    });
  }, []);

  const failed = useCallback((what: string) => (err: unknown) => {
    console.error(`Couldn't ${what}`, err);
    setError(`Couldn't ${what}`);
  }, []);

  /** Replace a saved highlight in its document's list. */
  const saved = useCallback(
    (docId: string) => (highlight: Highlight) =>
      update(docId, (m) => ({ ...m, highlights: m.highlights.map((h) => (h.id === highlight.id ? highlight : h)) })),
    [update],
  );

  const add = useCallback(
    (docId: string, anchor: TextAnchor, color: HighlightColor, note: string | null = null) =>
      addHighlight(docId, anchor, color, note).then(
        (highlight) => {
          update(docId, (m) => ({ ...m, highlights: [...m.highlights.filter((h) => h.id !== highlight.id), highlight] }));
          return highlight;
        },
        (err: unknown) => {
          failed("save the highlight")(err);
          return null;
        },
      ),
    [update, failed],
  );

  const recolor = useCallback(
    (docId: string, highlightId: string, color: HighlightColor) =>
      updateHighlight(docId, highlightId, { color }).then(saved(docId), failed("change the highlight")),
    [saved, failed],
  );

  const setNote = useCallback(
    (docId: string, highlightId: string, note: string | null, images?: readonly NoteImage[]) =>
      updateHighlight(docId, highlightId, { note: note?.trim() ? note : null, ...(images === undefined ? {} : { images }) }).then(saved(docId), failed("save the note")),
    [saved, failed],
  );

  const remove = useCallback(
    (docId: string, highlightId: string) =>
      deleteHighlight(docId, highlightId).then(
        () => update(docId, (m) => ({ ...m, highlights: m.highlights.filter((h) => h.id !== highlightId) })),
        failed("remove the highlight"),
      ),
    [update, failed],
  );

  const setLoop = useCallback(
    (docId: string, highlightId: string, changes: { state?: NoteState; private?: boolean | null }) =>
      updateHighlight(docId, highlightId, changes).then(saved(docId), failed("change the note")),
    [saved, failed],
  );

  const setSection = useCallback(
    (docId: string, highlightId: string, section: BookmarkHeading[]) =>
      updateHighlight(docId, highlightId, { section }).then(saved(docId), (err: unknown) => {
        console.error("Couldn't save the note's section", err);
      }),
    [saved],
  );

  const takePassage = useCallback(
    (docId: string, highlightId: string, replacement: Pick<TextAnchor, "quote" | "position">) =>
      updateHighlight(docId, highlightId, { replacement }).then(saved(docId), (err: unknown) => {
        console.error("Couldn't save the agent's passage", err);
      }),
    [saved],
  );

  const setDocumentNoteLoop = useCallback(
    (docId: string, changes: { state?: NoteState; private?: boolean | null }) => {
      const note = byDoc.get(docId)?.note;
      if (note === undefined) return Promise.resolve();
      return setDocumentNote(docId, { text: note.text, requestedStatus: note.requestedStatus, ...changes }).then(
        (savedNote) => update(docId, (m) => withNote(m, savedNote)),
        failed("change the note on the document"),
      );
    },
    [byDoc, update, failed],
  );

  const reply = useCallback(
    (docId: string, highlightId: string | null, text: string, choice?: number, images?: readonly NoteImage[]) =>
      replyToNote(docId, highlightId, text, choice, images).then((note) => {
        if (highlightId === null) update(docId, (m) => withNote(m, note as DocumentNote));
        else saved(docId)(note as Highlight);
      }, failed("send the reply")),
    [update, saved, failed],
  );

  const editReply = useCallback(
    (docId: string, highlightId: string | null, replyId: string, text: string, choice?: number | null, images?: readonly NoteImage[]) =>
      editNoteReply(docId, highlightId, replyId, text, choice, images).then((note) => {
        if (highlightId === null) update(docId, (m) => withNote(m, note as DocumentNote));
        else saved(docId)(note as Highlight);
      }, failed("save the reply")),
    [update, saved, failed],
  );

  const deleteReply = useCallback(
    (docId: string, highlightId: string | null, replyId: string) =>
      deleteNoteReply(docId, highlightId, replyId).then((note) => {
        if (highlightId === null) update(docId, (m) => withNote(m, note as DocumentNote));
        else saved(docId)(note as Highlight);
      }, failed("delete the reply")),
    [update, saved, failed],
  );

  // Seen is shown at once (the new-reply dots go), then saved
  const markSeen = useCallback(
    (docId: string, highlightId: string | null, status: string | null = null) => {
      const seen = new Date().toISOString();
      update(docId, (m) => {
        if (highlightId !== null) return { ...m, highlights: m.highlights.map((h) => (h.id === highlightId ? { ...h, seen } : h)) };
        if (m.note === undefined) return m;
        const { statusSeen: _, ...note } = m.note;
        return { ...m, note: status === null ? { ...note, seen } : { ...note, seen, statusSeen: status } };
      });
      return markNoteSeen(docId, highlightId, status).catch(failed("mark the replies as read"));
    },
    [update, failed],
  );

  // A send changes states and rounds across documents: reload them
  const send = useCallback(
    (docs: readonly SendDocument[], markSent: boolean, agent: string | null = null, message: SendMessage | null = null) =>
      sendNotes(docs, markSent, agent, message).then(
        async (round) => {
          await reload();
          return round;
        },
        (err: unknown) => {
          failed("record the sent notes")(err);
          return null;
        },
      ),
    [reload, failed],
  );
  const unsend = useCallback(
    (round: SentRound) => unsendNotes(round).then(reload, failed("undo sending")),
    [reload, failed],
  );

  const removeBookmark = useCallback(
    (docId: string, bookmarkId: string) =>
      deleteBookmark(docId, bookmarkId).then(
        () => update(docId, (m) => ({ ...m, bookmarks: m.bookmarks.filter((b) => b.id !== bookmarkId) })),
        failed("remove the bookmark"),
      ),
    [update, failed],
  );

  const toggleBookmark = useCallback(
    (docId: string, heading: BookmarkHeading | null) => {
      const existing = findBookmark(byDoc.get(docId)?.bookmarks ?? [], heading);
      if (existing !== undefined) return removeBookmark(docId, existing.id);
      return addBookmark(docId, heading).then(
        (bookmark) =>
          update(docId, (m) => ({ ...m, bookmarks: [...m.bookmarks.filter((b) => b.id !== bookmark.id), bookmark] })),
        failed("save the bookmark"),
      );
    },
    [byDoc, update, removeBookmark, failed],
  );

  // Moving or deleting a missing document's marks changes the whole listing: reload it
  const relink = useCallback(
    (recordId: string, docId: string) => relinkMarks(recordId, docId).then(reload, failed("move the marks")),
    [reload, failed],
  );
  const forget = useCallback(
    (recordId: string) => forgetMarks(recordId).then(reload, failed("delete the marks")),
    [reload, failed],
  );

  const saveDocumentNote = useCallback(
    (docId: string, note: NoteChanges) =>
      setDocumentNote(docId, note).then(
        (saved) => update(docId, (m) => withNote(m, saved)),
        failed("save the note on the document"),
      ),
    [update, failed],
  );

  const removeDocumentNote = useCallback(
    (docId: string) =>
      deleteDocumentNote(docId).then(
        () => update(docId, (m) => withNote(m, null)),
        failed("remove the note on the document"),
      ),
    [update, failed],
  );

  return {
    byDoc,
    loaded,
    add,
    recolor,
    setNote,
    remove,
    setLoop,
    setSection,
    takePassage,
    setDocumentNoteLoop,
    send,
    unsend,
    reply,
    editReply,
    deleteReply,
    markSeen,
    toggleBookmark,
    removeBookmark,
    saveDocumentNote,
    removeDocumentNote,
    missing,
    imagesFolder,
    relink,
    forget,
    error,
  };
}
