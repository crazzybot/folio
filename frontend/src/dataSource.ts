/**
 * dataSource.ts — Where documents and marks come from: the desktop app's
 * IPC bridge, or the live demo's bundle (demo/source.ts). api.ts chooses
 * one at startup.
 */

import type { Approval } from "../../packages/core/src/presets";
import type {
  Bookmark,
  BookmarkHeading,
  DocumentContent,
  DocumentNote,
  DocumentMeta,
  DocumentRead,
  FileContent,
  FileEntry,
  FileMatches,
  Highlight,
  HighlightColor,
  MarksListing,
  NoteImage,
  NoteState,
  SearchResult,
  SendDocument,
  SendMessage,
  SentRound,
  TextAnchor,
} from "./types";

/** A new highlight: where it is, its colour and an optional note. */
export type NewHighlight = TextAnchor & { color: HighlightColor; note: string | null };
/** `private` null: back to the default (private without a note, feedback with one). */
export type HighlightChanges = {
  color?: HighlightColor;
  note?: string | null;
  /** Its screenshots; absent, with a note, they stay. */
  images?: readonly NoteImage[];
  state?: NoteState;
  private?: boolean | null;
  /** Where the passage is now: not an edit, so `updated` stays (empty: before the first heading). */
  section?: BookmarkHeading[];
  /** Where the agent's passage was found: it becomes the quote, the old one kept as `replaced`. Ignored once taken. */
  replacement?: Pick<TextAnchor, "quote" | "position">;
};
/** A document's note as set: both null (or blank) removes it. Privacy carries over unless given; so does the state, unless given or the text or status changed (open again). */
export type NoteChanges = {
  text: string | null;
  requestedStatus: string | null;
  /** Its screenshots: absent keeps them. */
  images?: readonly NoteImage[];
  state?: NoteState;
  private?: boolean | null;
  /** A spec-kit feature's or OpenSpec change's approval (framework-presets.md §5): absent keeps it, null takes it off. */
  approval?: Approval | null;
};

/** The open workspace folder: its name, and its absolute path where there is one (not in the demo). */
export type WorkspaceInfo = { name: string; path: string | null };

export interface DataSource {
  /** The open workspace folder; null with none. */
  workspace(): Promise<WorkspaceInfo | null>;
  listDocuments(): Promise<DocumentMeta[]>;
  listAttachments(): Promise<string[]>;
  searchDocuments(query: string): Promise<SearchResult[]>;
  /** `encoded`: the location with each segment URI-encoded. */
  workspaceFileUrl(encoded: string): string;
  getDocumentContent(id: string): Promise<DocumentContent>;
  /** The documents changed: files on disk, or the live demo's revisions. Returns an unsubscribe function. */
  onWorkspaceChange(callback: () => void): () => void;
  /** The workspace's folders and files, for the Files tab (docs/design/all-files.md); null where there are only documents: the live demo. */
  files: {
    /** The entries of a folder ("" is the workspace). */
    list(folder: string): Promise<FileEntry[]>;
    /** What to show of a file; `showSecret`: the user asked to see one that may hold secrets. */
    content(location: string, showSecret: boolean): Promise<FileContent>;
    /** Files under `folder` by name or path. */
    find(query: string, folder: string): Promise<FileMatches>;
    /** Any file changed. Returns an unsubscribe function. */
    onChange(callback: () => void): () => void;
  } | null;
  /** Which version of each document was last read. */
  reads: {
    list(): Promise<DocumentRead[]>;
    /** Record that the version with `sha1` was read; refused when the document has changed since. */
    mark(docId: string, sha1: string): Promise<void>;
    /** The text of the version last read; null without a record or a snapshot of it. */
    snapshot(docId: string): Promise<string | null>;
    /** Go back one read: changed again, or new when there was none before. */
    unmark(docId: string): Promise<void>;
    /** Mark every document under `folder` ("" for all) read at its current version. */
    markFolder(folder: string): Promise<void>;
  };
  /** Screenshots on notes (docs/design/note-screenshots.md); null where they can't be kept: the live demo. */
  images: {
    add(image: Blob): Promise<NoteImage>;
    read(sha1: string): Promise<Blob>;
  } | null;
  marks: {
    list(): Promise<MarksListing>;
    addHighlight(docId: string, body: NewHighlight): Promise<Highlight>;
    updateHighlight(docId: string, highlightId: string, changes: HighlightChanges): Promise<Highlight>;
    deleteHighlight(docId: string, highlightId: string): Promise<void>;
    addBookmark(docId: string, heading: BookmarkHeading | null): Promise<Bookmark>;
    deleteBookmark(docId: string, bookmarkId: string): Promise<void>;
    /** Set the note on the document as a whole; resolves to it, or null when removed. */
    setNote(docId: string, note: NoteChanges): Promise<DocumentNote | null>;
    deleteNote(docId: string): Promise<void>;
    relink(recordId: string, docId: string): Promise<void>;
    forget(recordId: string): Promise<void>;
    /** Record a round of sent notes; with `markSent`, open notes become sent. With `agent`, sent to it rather than copied. */
    send(docs: readonly SendDocument[], markSent: boolean, agent?: string | null, message?: SendMessage | null): Promise<SentRound>;
    /** Undo a round: it goes, and the notes it made sent are open again. */
    unsend(round: SentRound): Promise<void>;
    /** The user's reply to a highlight's note (highlightId null: the document's note); resolves to the note. */
    reply(docId: string, highlightId: string | null, text: string, choice?: number, images?: readonly NoteImage[]): Promise<Highlight | DocumentNote>;
    /** Change the user's latest reply to a note, while nobody has answered it (`choice` null: no pick); resolves to the note. */
    editReply(docId: string, highlightId: string | null, replyId: string, text: string, choice?: number | null, images?: readonly NoteImage[]): Promise<Highlight | DocumentNote>;
    /** Delete the user's latest reply to a note, before it's sent; resolves to the note, in its state before the reply. */
    deleteReply(docId: string, highlightId: string | null, replyId: string): Promise<Highlight | DocumentNote>;
    /** Record that the user saw a note's thread; for the document's note, with the document's status then. */
    markSeen(docId: string, highlightId: string | null, status?: string | null): Promise<void>;
  };
}
