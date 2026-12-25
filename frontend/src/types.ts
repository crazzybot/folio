import type { Bookmark, DocumentNote, Highlight, NoteImage, Round } from "../../packages/core/src/markTypes";
import type { MessageAbout } from "../../packages/core/src/reviewNotes";


// The documents' types are the core's, which the scanner fills
// (packages/core/src/headings.ts and metadata.ts, both without Node).
export type { TaskCount, Heading } from "../../packages/core/src/headings";
export type { DocumentMeta, Metadata } from "../../packages/core/src/metadata";

// The Files tab's files (docs/design/all-files.md)
export type { FileContent, FileEntry, FileMatches } from "../../packages/core/src/fileTypes";

export interface DocumentContent {
  id: string;
  content: string;
  /** The SHA-1 of the version shown, which Mark as read records; absent when it couldn't be read. */
  sha1?: string;
}

/** A version of a document that was read (packages/core/src/reads.ts). */
export interface ReadVersion {
  sha1: string;
  /** ISO-8601. */
  at: string;
}

/** A document's current version and what was last read of it. */
export interface DocumentRead {
  docId: string;
  sha1: string;
  /** Null when it was never read: it appeared after Folio first saw the workspace. */
  read: ReadVersion | null;
  /** Recorded when Folio first saw the workspace, not actually read. */
  baseline: boolean;
}

/** A matching line in a document (full-text search). */
export interface SearchMatch {
  /** 1-based line number. */
  line: number;
  /** The line, shortened around the match when long. */
  text: string;
  /** The match within `text`: [start, end). */
  start: number;
  end: number;
  /** 0-based index of this match among the document's matches. */
  occurrence: number;
}

export interface SearchResult {
  id: string;
  matchCount: number;
  /** The first few matches. */
  matches: SearchMatch[];
}

export type PanelSide = "left" | "right";

/** Whether the desktop window's history has entries behind / ahead of the current one. */
export interface NavigationState {
  canGoBack: boolean;
  canGoForward: boolean;
}

// ─── Marks ───────────────────────────────────────────────────────────────────

// The marks' types are the core's, which stores and validates them
// (packages/core/src/markTypes.ts): one definition, so a field added there
// reaches the frontend, and a field the frontend sets must be added there.
export type {
  Author,
  Bookmark,
  BookmarkHeading,
  DocumentNote,
  Highlight,
  NoteKind,
  NoteState,
  Reply,
  Round,
  Thread,
  NoteImage,
} from "../../packages/core/src/markTypes";
export { COLORS as HIGHLIGHT_COLORS } from "../../packages/core/src/markTypes";
export type { Color as HighlightColor } from "../../packages/core/src/markTypes";

/** Where a highlight is in the document's rendered text (see anchoring.ts and sectionAnchor.ts). */
export type TextAnchor = Pick<Highlight, "quote" | "position" | "section">;

export interface DocumentMarks {
  docId: string;
  location: string;
  /** Absent when there's none. */
  note?: DocumentNote;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  /** The latest rounds its notes were sent in, oldest first; absent when none. */
  rounds?: Round[];
}

/** One document's notes in a send. */
export interface SendDocument {
  docId: string;
  highlightIds: string[];
  /** Whether its note on the document as a whole is sent. */
  documentNote: boolean;
  /** With Send, the session they're for (its pid): no other one takes them. */
  to?: number;
}

/** A recorded send: per document, the notes it made sent (what Undo sets back to open). */
/** The user's message from the Send dialog, and the sessions (pids) Send gives it to (send-message.md). */
export interface SendMessage {
  text: string;
  to: number[];
  /** What it's about: a document or folder, by the path the agent is given; absent, the whole workspace. */
  about?: MessageAbout;
  images?: readonly NoteImage[];
  /** Commit this round: the repository's workspace location (request-answers.md §5). */
  commit?: string;
}

export interface SentRound {
  roundId: string;
  documents: SendDocument[];
}

/** The marks of a file in the workspace that no longer exists. */
export interface MissingMarks {
  /** Identifies the marks, to move or delete them. */
  recordId: string;
  note?: DocumentNote;
  /** Where the file was (workspace-relative). */
  location: string;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  /** The document they probably belong to now: same name, and most marks found in it. */
  suggestion: { docId: string; location: string } | null;
  /** The other git branch the file is on; absent when it's on none. */
  branch?: string;
}

// What the desktop app tells the page about git and agents in a review
// loop: the core's types (packages/core/src/desktopState.ts), named here
// as the frontend uses them.
export type {
  AgentSession,
  Change as GitChange,
  GitState,
  LastCommit as GitLastCommit,
  Repository as GitRepository,
  RoundDocument,
  RoundTasks,
  WorkRound,
  Worktree as GitWorktree,
} from "../../packages/core/src/desktopState";

// What Folio keeps in ~/.folio, for Settings → Stored data (stored-data.md)
export type { StoredCounts, StoredData, StoredMove, StoredPart, StoredRemoval, StoredRow } from "../../packages/core/src/storedDataTypes";

// Messages sent to agents from Folio and their answers (request-answers.md)
export type { MessageRequest, RequestState } from "../../packages/core/src/requestTypes";

/** A message from the Messages panel: to sessions `to`, or the user's answer to request `inReplyTo`. */
export interface OutgoingMessage {
  text: string;
  to: number[];
  inReplyTo?: string;
  /** The option of the agent's question it picks. */
  choice?: number;
  /** What a new message is about (an answer keeps its request's). */
  about?: MessageAbout;
  images?: readonly NoteImage[];
}

export interface MarksListing {
  documents: DocumentMarks[];
  missing: MissingMarks[];
  /** Where the notes' screenshots are kept, for **Copy** to name them; absent in the live demo. */
  imagesFolder?: string;
}
