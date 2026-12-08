import type { Bookmark, DocumentNote, Highlight, Round } from "../../packages/core/src/markTypes";
import type { MessageAbout } from "../../packages/core/src/reviewNotes";


/** How many of a document's (or a section's) tasks are ticked (task-progress.md). */
export interface TaskCount {
  done: number;
  total: number;
}

/** A section heading, as rendered (no markdown syntax). */
export interface Heading {
  level: number; // 1-6
  text: string;
  /** The tasks under it, its subsections' included; left out when there are none. */
  tasks?: TaskCount;
}

/** What a document says about itself: front matter fields, or its status line. */
export interface Metadata {
  /** First word of the status, lowercased: "accepted", "superseded", "draft"… */
  status: string | null;
  /** The status as written, when it says more than that word ("superseded by ADR-0005"); may hold Markdown links. */
  statusDetail: string | null;
  date: string | null;
  /** decision-makers / deciders. */
  people: string[];
  /** Lowercased, without "#". */
  tags: string[];
  /** The 1-based line the status is written on (front matter or a "Status:" line); null without a status. */
  statusLine: number | null;
  /** Its task list items, ticked and all; left out when it has none. */
  tasks?: TaskCount;
}

export interface DocumentMeta {
  id: string;
  filename: string;
  location: string; // relative path from workspace root
  title: string;
  created: string; // ISO-8601
  headings: Heading[];
  /** Left out when the document has none of its fields. */
  meta?: Metadata;
}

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
}

/** A recorded send: per document, the notes it made sent (what Undo sets back to open). */
/** The user's message from the Send dialog, and the sessions (pids) Send gives it to (send-message.md). */
export interface SendMessage {
  text: string;
  to: number[];
  /** What it's about: a document or folder, by the path the agent is given; absent, the whole workspace. */
  about?: MessageAbout;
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

/** A worktree of a git repository (desktop/src/git.ts). */
export interface GitWorktree {
  path: string;
  /** Null when its HEAD is detached. */
  branch: string | null;
  /** The worktree the workspace is in. */
  current: boolean;
}

/** A document changed on the branch (desktop/src/git.ts). */
export interface GitChange {
  /** Its workspace location. */
  location: string;
  /** Added or modified since the merge base with the base branch. */
  status: "A" | "M";
  /** Whether it has changes that aren't committed (untracked counts). */
  uncommitted: boolean;
}

/** The last commit that touched a document (desktop/src/git.ts). */
export interface GitLastCommit {
  subject: string;
  author: string;
  /** ISO 8601. */
  date: string;
  /** Whether its message has a `Co-Authored-By: Claude` trailer. */
  withClaude: boolean;
}

/** A git repository of the workspace (desktop/src/git.ts). */
export interface GitRepository {
  /** Its root's workspace location ("projects/api"); "" for the repository the workspace is in. */
  location: string;
  /** Its root's absolute path. */
  root: string;
  /** Null when HEAD is detached. */
  branch: string | null;
  /** The short commit of HEAD; null before the first commit. */
  head: string | null;
  /** The branch it's compared with: chosen in the branch menu, else "origin/main", "main" or "master"; null when none. */
  base: string | null;
  /** Whether `base` was chosen in the branch menu rather than found. */
  baseChosen: boolean;
  /** For a linked worktree, the path of the main checkout; else null. */
  mainCheckout: string | null;
  worktrees: GitWorktree[];
  /** Markdown documents in the workspace changed on the branch. */
  changes: GitChange[];
}

/** An agent in a review loop on the workspace: it takes the notes sent from documents under `location` (desktop/src/agents.ts). */
export interface AgentSession {
  /** Its MCP server's process: what End Review Loop names. */
  pid: number;
  /** Its folder's workspace location ("projects/api"); "" when it's the workspace or holds it. */
  location: string;
  root: string;
  /** "Claude Code". */
  client: string;
  /** Waiting for notes, or working on the last ones (it takes new ones next). */
  state: "waiting" | "working";
  /** The agent panel session it runs in, when it runs in one. */
  panelSession?: string;
}

export interface GitState {
  repositories: GitRepository[];
}

export interface MarksListing {
  documents: DocumentMarks[];
  missing: MissingMarks[];
}
