/**
 * demo/marks.ts — Highlights and bookmarks for the live demo, kept in the
 * visitor's browser instead of ~/.folio. They behave like the desktop
 * app's (packages/core/src/marks.ts): the same shapes, an existing bookmark
 * returned rather than duplicated, a blank note removed.
 *
 * Nothing is shared, so there's no validation beyond what the UI already
 * ensures. The demo's documents never move or disappear, so there are never
 * missing documents, and relink / forget have nothing to do.
 *
 * Until the visitor changes something, the marks are the bundle's seed
 * marks; reset() brings them back. When storage is unavailable (blocked,
 * or private browsing that refuses writes) the marks are kept in memory
 * and last until the page is closed.
 */

import { MAX_ROUNDS } from "../../../packages/core/src/markTypes";
import { openOptions } from "../../../packages/core/src/reviewNotes";
import type { HighlightChanges, NewHighlight, NoteChanges } from "../dataSource";
import type {
  Bookmark,
  BookmarkHeading,
  DocumentMarks,
  DocumentNote,
  Highlight,
  MarksListing,
  NoteState,
  Round,
  SendDocument,
  SentRound,
} from "../types";

export const STORAGE_KEY = "folio.demo.marks";
const VERSION = 1;

/** One document's marks, as stored. */
export interface StoredMarks {
  bookmarks: Bookmark[];
  highlights: Highlight[];
  /** The note on the document as a whole; absent when there's none. */
  note?: DocumentNote;
  /** The latest rounds its notes were sent in; absent when none. */
  rounds?: Round[];
}

/** What's kept under STORAGE_KEY. */
interface Saved {
  version: number;
  documents: Record<string, StoredMarks>;
}

/** The simulated agent's answer to a note. */
export interface AgentAnswer {
  text: string;
  addressed: boolean;
  /** The text that now stands where the note's quote was. */
  passage?: string;
  /** A choice for the visitor, 2 to 4. */
  options?: string[];
}

/** The notes of a round that the agent hasn't answered yet, on one document. */
export interface WaitingNotes {
  docId: string;
  highlights: Highlight[];
  /** The note on the document as a whole; null when it isn't one of them. */
  documentNote: DocumentNote | null;
}

/** The parts of Storage the store uses (localStorage, or a stand-in in tests). */
export type MarksStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function now(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function note(value: string | null | undefined): string | null {
  return value == null || value.trim() === "" ? null : value;
}

/**
 * `mark` with a state and privacy change applied: open and null are the
 * defaults, so they're left out. Resolving remembers the state it came
 * from, for Unresolve, as the desktop store does.
 */
function applyLoop(
  mark: { state?: NoteState; resolvedFrom?: NoteState; private?: boolean },
  changes: { state?: NoteState | undefined; private?: boolean | null | undefined },
): void {
  if (changes.state !== undefined) {
    const before = mark.state ?? "open";
    if (changes.state === "resolved" && before !== "resolved") {
      if (before === "open") delete mark.resolvedFrom;
      else mark.resolvedFrom = before;
    }
    if (changes.state === "open") delete mark.state;
    else mark.state = changes.state;
  }
  if (changes.private !== undefined) {
    if (changes.private === null) delete mark.private;
    else mark.private = changes.private;
  }
}

function sameHeading(a: BookmarkHeading | null, b: BookmarkHeading | null): boolean {
  return a === null || b === null ? a === b : a.text === b.text && a.level === b.level && a.occurrence === b.occurrence;
}

export class DemoMarks {
  private documents: Record<string, StoredMarks>;
  private storage: MarksStorage | null;

  /**
   * @param listed  the demo's documents now, for listing order and locations
   * @param seed    the marks a first visit starts with, by document id
   * @param storage where the marks are kept; null keeps them in memory
   */
  constructor(
    private readonly listed: () => readonly { id: string; location: string }[],
    private readonly seed: Readonly<Record<string, StoredMarks>>,
    storage: MarksStorage | null,
  ) {
    this.storage = storage;
    this.documents = this.load() ?? structuredClone(this.seed);
  }

  private load(): Record<string, StoredMarks> | null {
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      if (raw == null) return null;
      const saved = JSON.parse(raw) as Saved;
      return saved.version === VERSION && typeof saved.documents === "object" ? saved.documents : null;
    } catch {
      return null; // Unreadable or damaged: start from the seed
    }
  }

  private save(): void {
    try {
      const saved: Saved = { version: VERSION, documents: this.documents };
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      this.storage = null; // From now on, in memory only
    }
  }

  private marksOf(docId: string): StoredMarks {
    return (this.documents[docId] ??= { bookmarks: [], highlights: [] });
  }

  /** Save, dropping a document with no marks left. */
  private changed(docId: string): void {
    const marks = this.documents[docId];
    if (marks !== undefined && marks.bookmarks.length === 0 && marks.highlights.length === 0 && marks.note === undefined) {
      delete this.documents[docId];
    }
    this.save();
  }

  private highlight(docId: string, highlightId: string): Highlight {
    const found = this.documents[docId]?.highlights.find((h) => h.id === highlightId);
    if (found === undefined) throw new Error(`Highlight '${highlightId}' not found`);
    return found;
  }

  /** The marks of the documents that have any, in document-list order. */
  list(): MarksListing {
    const documents: DocumentMarks[] = [];
    for (const { id, location } of this.listed()) {
      const marks = this.documents[id];
      if (marks === undefined) continue;
      documents.push({ docId: id, location, ...structuredClone(marks) });
    }
    return { documents, missing: [] };
  }

  addHighlight(docId: string, body: NewHighlight): Highlight {
    const time = now();
    const highlight: Highlight = {
      id: newId(),
      color: body.color,
      note: note(body.note),
      quote: { ...body.quote },
      position: { ...body.position },
      ...(body.section === undefined || body.section.length === 0 ? {} : { section: structuredClone(body.section) }),
      created: time,
      updated: time,
    };
    this.marksOf(docId).highlights.push(highlight);
    this.changed(docId);
    return structuredClone(highlight);
  }

  updateHighlight(docId: string, highlightId: string, changes: HighlightChanges): Highlight {
    const highlight = this.highlight(docId, highlightId);
    if (changes.color !== undefined) highlight.color = changes.color;
    // New wording is new feedback: it goes with the next round
    const edited = "note" in changes && note(changes.note) !== highlight.note;
    if ("note" in changes) highlight.note = note(changes.note);
    applyLoop(highlight, edited && changes.state === undefined ? { ...changes, state: "open" } : changes);
    if (changes.section !== undefined) {
      if (changes.section.length === 0) delete highlight.section;
      else highlight.section = structuredClone(changes.section);
    }
    if (changes.replacement !== undefined && highlight.passage !== undefined) {
      // An agent's note placed for the first time replaced nothing
      if (highlight.passage.first !== true) highlight.replaced = { exact: highlight.quote.exact, at: highlight.passage.at };
      highlight.quote = { ...changes.replacement.quote };
      highlight.position = { ...changes.replacement.position };
      delete highlight.passage;
    }
    // Only where the passage is: not a change the visitor made
    if (Object.keys(changes).some((key) => key !== "section" && key !== "replacement")) highlight.updated = now();
    this.changed(docId);
    return structuredClone(highlight);
  }

  deleteHighlight(docId: string, highlightId: string): void {
    const highlight = this.highlight(docId, highlightId);
    const marks = this.marksOf(docId);
    marks.highlights = marks.highlights.filter((h) => h !== highlight);
    this.changed(docId);
  }

  /** Bookmark the document (`heading` null) or a heading; an existing bookmark is returned as it is. */
  addBookmark(docId: string, heading: BookmarkHeading | null): Bookmark {
    const marks = this.marksOf(docId);
    const existing = marks.bookmarks.find((b) => sameHeading(b.heading, heading));
    if (existing !== undefined) return structuredClone(existing);
    const bookmark: Bookmark = { id: newId(), heading: heading === null ? null : { ...heading }, created: now() };
    marks.bookmarks.push(bookmark);
    this.changed(docId);
    return structuredClone(bookmark);
  }

  deleteBookmark(docId: string, bookmarkId: string): void {
    const marks = this.documents[docId];
    if (marks === undefined || !marks.bookmarks.some((b) => b.id === bookmarkId)) {
      throw new Error(`Bookmark '${bookmarkId}' not found`);
    }
    marks.bookmarks = marks.bookmarks.filter((b) => b.id !== bookmarkId);
    this.changed(docId);
  }

  /** Set the document's note; with no comment, status or approval left it's removed (and resolves to null). */
  setNote(docId: string, changes: NoteChanges): DocumentNote | null {
    const marks = this.marksOf(docId);
    const text = note(changes.text);
    const requestedStatus = changes.requestedStatus?.trim() || null;
    // As the desktop store: absent keeps the approval, null takes it off
    const approval = changes.approval === undefined ? marks.note?.approval : (changes.approval ?? undefined);
    if (text === null && requestedStatus === null && approval === undefined) {
      delete marks.note;
      this.changed(docId);
      return null;
    }
    const time = now();
    // A new comment or status asked for goes with the next round
    const old = marks.note;
    const sameApproval = approval?.step === old?.approval?.step && approval?.state === old?.approval?.state;
    const edited = old !== undefined && (text !== old.text || requestedStatus !== old.requestedStatus || !sameApproval);
    const { approval: _old, ...kept } = old ?? {};
    marks.note = { ...kept, text, requestedStatus, ...(approval === undefined ? {} : { approval }), created: old?.created ?? time, updated: time };
    applyLoop(marks.note, edited && changes.state === undefined ? { ...changes, state: "open" } : changes);
    this.changed(docId);
    return structuredClone(marks.note);
  }

  deleteNote(docId: string): void {
    const marks = this.documents[docId];
    if (marks?.note === undefined) throw new Error("The document has no note");
    delete marks.note;
    this.changed(docId);
  }

  /** Record a round of sent notes, as the desktop store does, to `agent` or copied; the demo has no file to fingerprint. */
  send(docs: readonly SendDocument[], markSent: boolean, agent: string | null = null): SentRound {
    const roundId = newId();
    const sent: SendDocument[] = [];
    for (const doc of docs) {
      const marks = this.documents[doc.docId];
      if (marks === undefined) continue;
      const wanted = new Set(doc.highlightIds);
      const done: SendDocument = { docId: doc.docId, highlightIds: [], documentNote: false };
      for (const h of marks.highlights) {
        if (markSent && wanted.has(h.id) && (h.state ?? "open") === "open") {
          h.state = "sent";
          done.highlightIds.push(h.id);
        }
      }
      const noteSent = doc.documentNote && marks.note !== undefined;
      if (noteSent && markSent && marks.note !== undefined && (marks.note.state ?? "open") === "open") {
        marks.note.state = "sent";
        done.documentNote = true;
      }
      const round: Round = {
        id: roundId,
        at: now(),
        ...(agent === null ? { via: "copy" } : { via: "send", client: agent, ...(doc.to === undefined ? {} : { to: doc.to }) }),
        sha1: "",
        notes: marks.highlights.filter((h) => wanted.has(h.id)).map((h) => h.id),
        ...(noteSent ? { documentNote: true } : {}),
      };
      marks.rounds = [...(marks.rounds ?? []), round].slice(-MAX_ROUNDS);
      sent.push(done);
      this.changed(doc.docId);
    }
    return { roundId, documents: sent };
  }

  /** Undo a send: its round goes, and what it made sent is open again. */
  unsend(round: SentRound): void {
    for (const doc of round.documents) {
      const marks = this.documents[doc.docId];
      if (marks === undefined) continue;
      const reopen = new Set(doc.highlightIds);
      for (const h of marks.highlights) if (reopen.has(h.id) && h.state === "sent") delete h.state;
      if (doc.documentNote && marks.note?.state === "sent") delete marks.note.state;
      const rounds = (marks.rounds ?? []).filter((r) => r.id !== round.roundId);
      if (rounds.length > 0) marks.rounds = rounds;
      else delete marks.rounds;
      this.changed(doc.docId);
    }
  }

  /**
   * The rounds sent to the agent with notes it hasn't answered, oldest
   * first: after a reload, those the page was closed on.
   */
  waitingRounds(): string[] {
    const rounds = Object.values(this.documents).flatMap((marks) => (marks.rounds ?? []).filter((r) => r.via === "send"));
    const ids = new Set(rounds.sort((a, b) => a.at.localeCompare(b.at)).map((r) => r.id));
    return [...ids].filter((id) => this.waitingNotes(id).length > 0);
  }

  /** The round's notes still there and not answered since, by document. */
  waitingNotes(roundId: string): WaitingNotes[] {
    return this.listed().flatMap(({ id: docId }) => {
      const marks = this.documents[docId];
      const round = marks?.rounds?.find((r) => r.id === roundId);
      if (marks === undefined || round === undefined) return [];
      const waits = (mark: Highlight | DocumentNote) =>
        mark.state !== "resolved" && !(mark.replies ?? []).some((r) => r.author.kind === "agent" && r.at > round.at);
      const highlights = marks.highlights.filter((h) => round.notes.includes(h.id) && waits(h));
      const documentNote = round.documentNote === true && marks.note !== undefined && waits(marks.note) ? structuredClone(marks.note) : null;
      return highlights.length === 0 && documentNote === null ? [] : [{ docId, highlights: structuredClone(highlights), documentNote }];
    });
  }

  /** The agent took a round: its notes show as being worked on. */
  pick(roundId: string): void {
    for (const marks of Object.values(this.documents)) {
      for (const round of marks.rounds ?? []) if (round.id === roundId) round.picked ??= now();
    }
    this.save();
  }

  /** The agent's own decision for the visitor, on `passage` (docs/design/agent-notes.md). */
  ask(docId: string, passage: string, note: string, options: readonly string[], agent: string): void {
    const time = now();
    this.marksOf(docId).highlights.push({
      id: newId(),
      color: "blue",
      note,
      // As a seed mark: the viewer finds the quote by its text
      quote: { exact: passage, prefix: "", suffix: "" },
      position: { start: 0, end: passage.length },
      author: { kind: "agent", name: agent },
      kind: "decision",
      options: [...options],
      state: "sent",
      created: time,
      updated: time,
    });
    this.changed(docId);
  }

  /** The agent's decision on a document, if there's one: its latest. */
  decision(docId: string): Highlight | undefined {
    return structuredClone([...(this.documents[docId]?.highlights ?? [])].reverse().find((h) => h.kind === "decision"));
  }

  /** Resolve the note on a document, if it was answered. */
  resolveNote(docId: string): void {
    const target = this.documents[docId]?.note;
    if (target === undefined || target.state !== "addressed") return;
    applyLoop(target, { state: "resolved" });
    this.changed(docId);
  }

  /** The agent's reply to a note (highlightId null: the document's), as the desktop store records it. */
  answer(docId: string, highlightId: string | null, agent: string, { text, addressed, passage, options }: AgentAnswer): void {
    const target = highlightId === null ? this.documents[docId]?.note : this.highlight(docId, highlightId);
    if (target === undefined) throw new Error("The document has no note");
    const at = now();
    target.replies = [...(target.replies ?? []), { id: newId(), author: { kind: "agent", name: agent }, text, at, ...(options === undefined ? {} : { options }) }];
    target.state = addressed ? "addressed" : "sent";
    target.updated = at;
    if (passage !== undefined && "quote" in target) target.passage = { exact: passage, at };
    this.changed(docId);
  }

  /** The visitor's reply to a note (highlightId null: the document's), as the desktop store makes it: the note is open again. */
  reply(docId: string, highlightId: string | null, text: string, choice?: number): Highlight | DocumentNote {
    if (text.trim() === "") throw new Error("A reply needs some text");
    const target = highlightId === null ? this.documents[docId]?.note : this.highlight(docId, highlightId);
    if (target === undefined) throw new Error("The document has no note");
    checkChoice(target, choice);
    const at = now();
    // Remembers the state it reopened, for deleting it
    const reopened = target.state === undefined || target.state === "open" ? {} : { reopened: target.state };
    const picked = choice === undefined ? {} : { choice };
    target.replies = [...(target.replies ?? []), { id: newId(), author: { kind: "user" }, text, at, ...reopened, ...picked }];
    delete target.state;
    target.updated = at;
    this.changed(docId);
    return structuredClone(target);
  }

  /** The visitor's latest reply, changed while nobody has answered it, as the desktop store does: the note is open again. */
  editReply(docId: string, highlightId: string | null, replyId: string, text: string, choice?: number | null): Highlight | DocumentNote {
    if (text.trim() === "") throw new Error("A reply needs some text");
    const target = highlightId === null ? this.documents[docId]?.note : this.highlight(docId, highlightId);
    if (target === undefined) throw new Error("The document has no note");
    checkChoice(target, choice ?? undefined);
    const replies = target.replies ?? [];
    const last = replies[replies.length - 1];
    if (last?.id !== replyId || last.author.kind !== "user") throw new Error("Only your latest reply can be edited");
    const at = now();
    // Undefined keeps the pick, null takes it out
    const { choice: oldChoice, ...rest } = last;
    const kept = choice === undefined ? oldChoice : (choice ?? undefined);
    target.replies = [...replies.slice(0, -1), { ...rest, text, at, ...(kept === undefined ? {} : { choice: kept }) }];
    delete target.state;
    target.updated = at;
    this.changed(docId);
    return structuredClone(target);
  }

  /** The visitor's latest reply, deleted before it's sent, as the desktop store does: the note goes back to its state before it. */
  deleteReply(docId: string, highlightId: string | null, replyId: string): Highlight | DocumentNote {
    const target = highlightId === null ? this.documents[docId]?.note : this.highlight(docId, highlightId);
    if (target === undefined) throw new Error("The document has no note");
    const replies = target.replies ?? [];
    const last = replies[replies.length - 1];
    if (last?.id !== replyId || last.author.kind !== "user" || (target.state ?? "open") !== "open") {
      throw new Error("Only your latest reply can be deleted, before it's sent");
    }
    if (replies.length === 1) delete target.replies;
    else target.replies = replies.slice(0, -1);
    if (last.reopened === undefined || last.reopened === "open") delete target.state;
    else target.state = last.reopened;
    target.updated = now();
    this.changed(docId);
    return structuredClone(target);
  }

  markSeen(docId: string, highlightId: string | null, status: string | null = null): void {
    const target = highlightId === null ? this.documents[docId]?.note : this.highlight(docId, highlightId);
    if (target === undefined) throw new Error("The document has no note");
    target.seen = now();
    if (highlightId === null && "requestedStatus" in target) {
      if (status === null) delete target.statusSeen;
      else target.statusSeen = status;
    }
    this.changed(docId);
  }

  /** Back to the seed marks: the visitor's own are removed. */
  reset(): void {
    this.documents = structuredClone(this.seed);
    try {
      this.storage?.removeItem(STORAGE_KEY);
    } catch {
      // In memory only; the seed is already back
    }
  }
}

/** A pick must be one of the options the agent offers now, as the desktop store checks. */
function checkChoice(target: Highlight | DocumentNote, choice: number | undefined): void {
  if (choice === undefined) return;
  const options = openOptions(target) ?? [];
  if (!Number.isInteger(choice) || choice < 0 || choice >= options.length) throw new Error("Not one of the decision's options");
}
