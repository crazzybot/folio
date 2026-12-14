/**
 * storedDataTypes.ts — What Settings → Stored data shows: the data Folio
 * keeps in ~/.folio, by folder (docs/design/stored-data.md). The listing is
 * in storedData.ts. No Node imports: the frontend imports this.
 */

/** What a folder's data, or its deleted documents' data, holds. */
export interface StoredCounts {
  /** Highlights with a note, and notes on documents. */
  notes: number;
  /** Of those, the ones not resolved. */
  unresolved: number;
  /** Highlights without a note. */
  highlights: number;
  bookmarks: number;
  /** Documents with read history. */
  read: number;
  /** Messages to agents. */
  messages: number;
}

/** Why a folder's data can't be removed now. */
export type StoredBlock =
  | { kind: "open" }
  /** Inside the open folder, so its notes are on screen too. */
  | { kind: "inside-open" }
  /** An agent is in a review loop on it. */
  | { kind: "agent"; client: string };

export interface StoredRow {
  /** Names the row for a removal; never a path. */
  id: string;
  /** The folder's name; null for the documents in no folder opened in Folio. */
  name: string | null;
  /** The folder, with the home folder as "~"; null as for `name`. */
  folder: string | null;
  state: "found" | "not-found" | "no-drive";
  /** Null when its data can be removed whole. */
  blocked: StoredBlock | null;
  counts: StoredCounts;
  /** Its files, with the snapshots only it uses. */
  bytes: number;
  /** The latest time in its data (ISO 8601); null when there's none. */
  lastUsed: string | null;
  /** Its documents that were deleted. */
  deleted: { documents: number; counts: StoredCounts };
}

export interface StoredData {
  rows: StoredRow[];
  /** Everything in the data folder. */
  bytes: number;
  /** Files that are damaged, or a newer version's. */
  unreadable: number;
  /** Folders not found and not used for UNUSED_DAYS. */
  longUnused: number;
}

/** Days without use after which Settings mentions a folder that isn't found. */
export const UNUSED_DAYS = 90;

/** What to remove from a row: everything, or its deleted documents' data. */
export type StoredPart = "all" | "deleted";

export type StoredRemoval =
  | { status: "cancelled" }
  /** `kept`: documents and messages that changed meanwhile. */
  | { status: "removed"; kept: number }
  | { status: "failed"; message: string };

/** What became of **Locate…**: `to` is the new folder's name. */
export type StoredMove = { status: "cancelled" } | { status: "moved"; to: string; kept: number } | { status: "failed"; message: string };
