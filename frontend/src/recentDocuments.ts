/**
 * recentDocuments.ts — The documents read lately, and where the reader left
 * each one, for the toolbar's Recent menu (docs/design/recent-documents.md).
 *
 * A document joins the list once it has been on screen as long as it takes
 * to count as read (useReads.ts), so the documents clicked through on the
 * way somewhere stay out. Leaving one keeps the reading position, without
 * moving it in the list. Remembered per workspace (storage.ts).
 */

import type { ReadingPosition } from "./readingPosition";
import { getItem, setItem } from "./storage";

export interface RecentDocument {
  docId: string;
  /** Where the reader left it; null until they have. */
  position: ReadingPosition | null;
  /** The heading of the section they were in, if any. */
  section: string | null;
  /** When it was last on screen (ISO-8601); null for one kept before Folio noted it. */
  readAt: string | null;
}

/** How many documents the menu lists, besides the one shown. */
export const MAX_RECENT = 15;

/** Moved, or added, to the top: read just now. */
export function withViewed(list: readonly RecentDocument[], docId: string, now: Date = new Date()): RecentDocument[] {
  const known = list.find((d) => d.docId === docId) ?? { docId, position: null, section: null };
  // One more than the menu lists: the shown document is left out of it
  return [{ ...known, readAt: now.toISOString() }, ...list.filter((d) => d.docId !== docId)].slice(0, MAX_RECENT + 1);
}

/**
 * Where the reader left `docId`, if it's listed; its place in the list stays.
 * The one at the top was being read until now. Another was only clicked
 * through: it keeps its time, so the times stay in the list's order.
 */
export function withLeft(
  list: readonly RecentDocument[],
  docId: string,
  position: ReadingPosition,
  section: string | null,
  now: Date = new Date(),
): RecentDocument[] {
  return list.map((d, i) => (d.docId === docId ? { docId, position, section, readAt: i === 0 ? now.toISOString() : d.readAt } : d));
}

export function withRemoved(list: readonly RecentDocument[], docId: string): RecentDocument[] {
  return list.filter((d) => d.docId !== docId);
}

// ── Storage ──────────────────────────────────────────────────────────────────
// One key for every workspace, as {workspace: list}, the most recently used
// last. Not workspaceMemory.ts: its 50 workspaces of lists would outgrow
// what the desktop app keeps for a value (64 KB).

const STORAGE_KEY = "folio.recentDocuments";
const MAX_WORKSPACES = 10;
/** The longest section heading kept. */
const MAX_SECTION = 120;

function workspaceKey(): string {
  return window.markdownApi?.workspacePath ?? "";
}

function isPosition(value: unknown): value is ReadingPosition {
  if (value === null || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  return typeof p.atTop === "boolean" && typeof p.offset === "number" && typeof p.context === "string" && typeof p.fromMiddle === "number";
}

/** Saved lists that are malformed count as none, and malformed entries are dropped. */
export function parseRecent(value: unknown): RecentDocument[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown): RecentDocument[] => {
    if (item === null || typeof item !== "object") return [];
    const { docId, position, section, readAt } = item as Record<string, unknown>;
    if (typeof docId !== "string" || docId === "") return [];
    return [
      {
        docId,
        position: isPosition(position) ? position : null,
        section: typeof section === "string" ? section : null,
        readAt: typeof readAt === "string" && !Number.isNaN(Date.parse(readAt)) ? readAt : null,
      },
    ];
  });
}

function loadAll(): Map<string, unknown> {
  try {
    const saved: unknown = JSON.parse(getItem(STORAGE_KEY) ?? "{}");
    if (saved === null || typeof saved !== "object" || Array.isArray(saved)) return new Map();
    return new Map(Object.entries(saved as Record<string, unknown>));
  } catch {
    return new Map();
  }
}

/** This workspace's list. */
export function loadRecent(): RecentDocument[] {
  return parseRecent(loadAll().get(workspaceKey()));
}

/** Remember this workspace's list. */
export function saveRecent(list: readonly RecentDocument[]): void {
  const all = loadAll();
  const workspace = workspaceKey();
  all.delete(workspace);
  all.set(
    workspace,
    list.map((d) => ({ ...d, section: d.section === null ? null : d.section.slice(0, MAX_SECTION) })),
  );
  setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries([...all].slice(-MAX_WORKSPACES))));
}
