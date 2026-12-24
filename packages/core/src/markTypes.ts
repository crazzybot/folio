/**
 * markTypes.ts — The marks' data: highlights, bookmarks, notes and their
 * threads, as records store them (marks.ts, docs/design/marks.md).
 *
 * No Node imports, unlike the store: the frontend's review notes use these
 * types in the browser.
 */

import type { Approval } from "./presets";

export const COLORS = ["yellow", "green", "blue", "pink"] as const;
export const NOTE_STATES = ["open", "sent", "addressed", "resolved"] as const;
export const NOTE_KINDS = ["question", "decision", "comment"] as const;
/** The rounds a document keeps, the latest; the desktop app's store and the demo's both use it. */
export const MAX_ROUNDS = 5;

export type Color = (typeof COLORS)[number];

/**
 * Where a note is in the review loop: not sent yet, sent (the agent has it,
 * no answer), addressed (the agent says it's done), resolved (the user
 * agrees). Absent means open.
 */
export type NoteState = (typeof NOTE_STATES)[number];

/**
 * What an agent's note asks of the user: an answer in words, a pick of its
 * options, or nothing (it tells them something). Absent: the user's note.
 */
export type NoteKind = (typeof NOTE_KINDS)[number];

/** Who wrote a note or reply. Absent on a note: the user. */
export type Author =
  | { kind: "user" }
  /** A coding agent, named after its MCP client ("Claude Code"). */
  | { kind: "agent"; name: string }
  /** A pull request comment the user imported. */
  | { kind: "github"; login: string };

/** The images one note, reply or message can have. */
export const MAX_IMAGES = 5;
export const MAX_CAPTION = 200; // characters
/** An image's long edge, in pixels: the page scales larger ones down (note-screenshots.md §2). */
export const MAX_IMAGE_EDGE = 2000;
/** The text of a note that's only screenshots: one without text is private, and never sent. */
export const IMAGE_ONLY_TEXT = "See the screenshot.";

/** A screenshot the user put on a note, reply or message (note-screenshots.md): its file's name, by content, and its size. */
export interface NoteImage {
  sha1: string;
  type: "png" | "jpg";
  width: number;
  height: number;
  caption?: string;
}

/** An image's file name in ~/.folio/images. */
export function noteImageName(image: Pick<NoteImage, "sha1" | "type">): string {
  return `${image.sha1}.${image.type}`;
}

/** `value` as an image, or null when it isn't one: its name becomes a path, so it's checked wherever a record is read. */
export function noteImage(value: unknown): NoteImage | null {
  if (value === null || typeof value !== "object") return null;
  const { sha1, type, width, height, caption } = value as Record<string, unknown>;
  const size = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;
  if (typeof sha1 !== "string" || !/^[0-9a-f]{40}$/.test(sha1) || (type !== "png" && type !== "jpg") || !size(width) || !size(height)) return null;
  const words = typeof caption === "string" ? caption.replace(/\s+/g, " ").trim().slice(0, MAX_CAPTION) : "";
  return { sha1, type, width, height, ...(words === "" ? {} : { caption: words }) };
}

/** The images of a stored note, reply or message; what isn't one is left out. */
export function imagesOf(mark: { images?: unknown }): NoteImage[] {
  return Array.isArray(mark.images) ? mark.images.map(noteImage).filter((image) => image !== null) : [];
}

/** An answer in a note's thread. */
export interface Reply {
  id: string;
  author: Author;
  text: string;
  at: string;
  /** The note's state before this reply (the user's) reopened it: deleting the reply restores it. Absent: open. */
  reopened?: NoteState;
  /**
   * The user's answer to an agent's decision: the option picked (its index).
   * The text is their comment, or the option's when they wrote none.
   */
  choice?: number;
  /** An agent's reply that asks the user to pick: 2 to 4 options, as a decision's. */
  options?: string[];
  /**
   * An agent's reply that asks something, to answer in words (agent-questions.md).
   * A reply with options asks too, without it. Absent: an answer.
   */
  kind?: "question";
  /** The user's screenshots; an agent's reply has none. */
  images?: NoteImage[];
}

/** A note's thread (agent-integration): absent fields mean none yet. */
export interface Thread {
  /** Absent: the user. */
  author?: Author;
  /** Oldest first; absent when none. */
  replies?: Reply[];
  /** When the user last saw the thread: replies after it are unseen. */
  seen?: string;
}

export interface Highlight extends Thread {
  id: string;
  color: Color;
  note: string | null;
  quote: { exact: string; prefix: string; suffix: string };
  position: { start: number; end: number };
  /**
   * The headings above the passage, outermost first: where the note stays
   * when the passage can't be found (docs/design/placing-notes.md). Absent
   * before the first heading, and until the viewer has found the passage.
   */
  section?: BookmarkHeading[];
  /**
   * The text the agent says now stands where the quote was (its reply's
   * `passage`), until the viewer finds it and takes it as the quote.
   * `first`: the passage an agent put its own note on; until it's found, the
   * quote is the passage and the position its place in the source.
   */
  passage?: { exact: string; at: string; first?: true };
  /** The quote before the agent's passage took its place, shown struck through in the thread. */
  replaced?: { exact: string; at: string };
  created: string;
  updated: string;
  /** Absent: open. */
  state?: NoteState;
  /** The state Resolve took the note from: Unresolve goes back to it. Absent: open. Read only while resolved. */
  resolvedFrom?: NoteState;
  /**
   * Set only when the user chose: true keeps the mark out of the loop, false
   * sends a highlight without a note. Absent: private without a note,
   * feedback with one.
   */
  private?: boolean;
  /** An agent's note: what it asks of the user. Absent: the user's note. */
  kind?: NoteKind;
  /** A decision's options, 2 to 4; the user's pick is on their reply. */
  options?: string[];
  /** Screenshots on the user's note. */
  images?: NoteImage[];
}

/** A bookmarked heading: its text, level and which of the same-text, same-level headings. */
export interface BookmarkHeading {
  text: string;
  level: number;
  occurrence: number;
}

export interface Bookmark {
  id: string;
  /** null: the document itself. */
  heading: BookmarkHeading | null;
  created: string;
}

/** A note on the document as a whole: a comment and / or a status to change it to (document-notes.md). */
export interface DocumentNote extends Thread {
  text: string | null;
  requestedStatus: string | null;
  created: string;
  updated: string;
  /** Absent: open. */
  state?: NoteState;
  /** The state Resolve took the note from: Unresolve goes back to it. Absent: open. Read only while resolved. */
  resolvedFrom?: NoteState;
  /** true: kept out of the loop (a requested status is sent anyway). Absent: feedback. */
  private?: boolean;
  /** The document's status when the user last opened the note: a status reached since is new to them. */
  statusSeen?: string;
  /**
   * On a spec-kit feature's or OpenSpec change's main document: the user
   * approved it, asking for the framework's next step (framework-presets.md §5).
   */
  approval?: Approval;
  /** Screenshots with its text. */
  images?: NoteImage[];
}

/** Notes sent together: copied, sent to an agent in a review loop, or fetched by an agent. */
export interface Round {
  id: string;
  at: string;
  via: "copy" | "send" | "mcp";
  /** The agent that got them (via send or mcp): "Claude Code". */
  client?: string;
  /**
   * The session a round via send is for, by its process id (agents.ts): only
   * its wait takes it. Absent: any session waiting on the document takes it.
   */
  to?: number;
  /** The version sent: the document's SHA-1 then. */
  sha1: string;
  /** The highlights sent. */
  notes: string[];
  /** Whether the note on the document as a whole was sent. */
  documentNote?: boolean;
  /**
   * When the agent took the notes (a round via send: its wait returned
   * them), so they show as being worked on. Absent: not yet. A round via
   * mcp is the agent's own fetch, picked up as it's recorded.
   */
  picked?: string;
}
