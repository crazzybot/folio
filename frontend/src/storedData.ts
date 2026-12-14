/**
 * storedData.ts — The words of Settings → Stored data
 * (docs/design/stored-data.md): what Folio keeps about each folder.
 */
import { UNUSED_DAYS } from "../../packages/core/src/storedDataTypes";
import type { StoredCounts, StoredData, StoredMove, StoredRemoval, StoredRow } from "./types";

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** "310 KB", "1.6 MB": in thousands, as Finder shows sizes. */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return count(bytes, "byte");
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1000;
  let unit = 0;
  while (Math.round(value) >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  const digits = unit > 0 && value < 10 ? 1 : 0;
  return `${value.toLocaleString(undefined, { maximumFractionDigits: digits })} ${units[unit]}`;
}

/** The section's line in Settings: "4 folders · 1.6 MB". */
export function storedSummary(data: StoredData): string {
  return `${count(data.rows.filter((row) => row.folder !== null).length, "folder")} · ${formatBytes(data.bytes)}`;
}

/** "2 folders not found, last used over 90 days ago". */
export function unusedLine(folders: number): string {
  return `${count(folders, "folder")} not found, last used over ${UNUSED_DAYS} days ago`;
}

function countParts(counts: StoredCounts): string[] {
  const { notes, unresolved, highlights, bookmarks, read, messages } = counts;
  return [
    ...(notes > 0 ? [count(notes, "note") + (unresolved > 0 ? ` (${unresolved.toLocaleString()} not resolved)` : "")] : []),
    ...(highlights > 0 ? [count(highlights, "highlight")] : []),
    ...(bookmarks > 0 ? [count(bookmarks, "bookmark")] : []),
    ...(read > 0 ? [`${count(read, "document")} read`] : []),
    ...(messages > 0 ? [count(messages, "message")] : []),
  ];
}

/** "3 notes (1 not resolved) · 85 documents read · 310 KB". */
export function rowLine(row: StoredRow): string {
  if (row.bytes === 0) return "Only that it was opened in Folio";
  return [...countParts(row.counts), formatBytes(row.bytes)].join(" · ");
}

/** "4 deleted documents, 2 notes"; null when there are none. */
export function deletedLine({ deleted }: StoredRow): string | null {
  if (deleted.documents === 0) return null;
  const { notes } = deleted.counts;
  return count(deleted.documents, "deleted document") + (notes > 0 ? `, ${count(notes, "note")}` : "");
}

/** What the row says beside its name; null for a folder like any other. */
export function stateLabel(row: StoredRow): string | null {
  if (row.blocked?.kind === "open") return "Open";
  if (row.state === "not-found") return "Folder not found";
  if (row.state === "no-drive") return "Drive not connected";
  return null;
}

/** Why its data can't be removed whole; null when it can. */
export function blockedLine({ blocked }: StoredRow): string | null {
  if (blocked === null) return null;
  if (blocked.kind === "agent") return `${blocked.client} is in a review loop here`;
  return blocked.kind === "open"
    ? "To remove all of its data, open another folder first"
    : "Inside the open folder: to remove its data, open another folder first";
}

/** "Last used 2 September", with the year when it isn't this one. */
export function lastUsedLine(lastUsed: string | null, now = new Date()): string | null {
  const date = lastUsed === null ? null : new Date(lastUsed);
  if (date === null || Number.isNaN(date.getTime())) return null;
  const year = date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" as const };
  return `Last used ${date.toLocaleDateString(undefined, { day: "numeric", month: "long", ...year })}`;
}

/** The files that are damaged, or a newer version's. */
export function unreadableLine(files: number): string {
  return files === 1
    ? "1 file Folio can’t read, damaged or from a newer version. It’s never removed here."
    : `${files.toLocaleString()} files Folio can’t read, damaged or from a newer version. They’re never removed here.`;
}

/** What to say after **Locate…** moved a folder's data; null when the user cancelled. */
export function moveLine(result: StoredMove): string | null {
  if (result.status === "cancelled") return null;
  if (result.status === "failed") return result.message;
  const { to, kept } = result;
  return kept === 0
    ? `Its notes, read history and messages are now with ${to}`
    : `Moved to ${to}, except for ${count(kept, "document or message", "documents or messages")}: Folio can’t read its file there`;
}

/** What to say after a removal; null when there's nothing to add. */
export function removalLine(result: StoredRemoval): string | null {
  if (result.status === "failed") return result.message;
  if (result.status === "cancelled" || result.kept === 0) return null;
  return result.kept === 1 ? "1 document or message was kept: it changed meanwhile" : `${result.kept.toLocaleString()} documents or messages were kept: they changed meanwhile`;
}
