/**
 * metaFilter.ts — Filtering the document list by status and tags
 * (docs/design/frontmatter-metadata.md), to unread documents
 * (docs/design/reads.md) and to those changed on the git branch
 * (docs/design/git.md), and to spec-kit features and OpenSpec changes
 * waiting for review (docs/design/framework-presets.md §4). Applied right after Focus on
 * Folder, so the list, search, the Marks view and the status bar count all
 * follow it.
 *
 * Remembered per workspace by useMetaFilters.ts.
 */

import { KNOWN_STATUSES, statusKind } from "./status";
import type { DocumentMeta } from "./types";

export interface MetaFilters {
  statuses: readonly string[];
  tags: readonly string[];
  /** Only documents that are new or changed since they were read. */
  unread: boolean;
  /** Only documents changed on the git branch (desktop). */
  branch: boolean;
  /** Only the documents of framework units waiting for review (frameworks.ts). */
  waiting: boolean;
}

export const NO_FILTERS: MetaFilters = { statuses: [], tags: [], unread: false, branch: false, waiting: false };

export function hasFilters(filters: MetaFilters): boolean {
  return filters.statuses.length > 0 || filters.tags.length > 0 || filters.unread || filters.branch || filters.waiting;
}

/**
 * Documents with any of the statuses (if any are chosen) and any of the
 * tags (if any are chosen), unread (`unreadIds`) and changed on the branch
 * (`changedIds`) when those are chosen. `keep` stays listed whatever its
 * read state: the open document doesn't vanish from an Unread list once
 * it's read. With `changedIds` null (no git state yet, or none) the branch
 * filter is left out rather than emptying the list. The waiting filter
 * keeps the documents in `waitingIds`.
 */
export function filterByMeta(
  documents: DocumentMeta[],
  filters: MetaFilters,
  unreadIds: ReadonlySet<string> = new Set(),
  keep: string | null = null,
  changedIds: ReadonlySet<string> | null = null,
  waitingIds: ReadonlySet<string> = new Set(),
): DocumentMeta[] {
  if (!hasFilters(filters)) return documents;
  const statuses = new Set(filters.statuses);
  const tags = new Set(filters.tags);
  return documents.filter(
    (doc) =>
      (statuses.size === 0 || (doc.meta?.status != null && statuses.has(doc.meta.status))) &&
      (tags.size === 0 || (doc.meta?.tags ?? []).some((tag) => tags.has(tag))) &&
      (!filters.unread || unreadIds.has(doc.id) || doc.id === keep) &&
      (!filters.branch || changedIds === null || changedIds.has(doc.id)) &&
      (!filters.waiting || waitingIds.has(doc.id)),
  );
}

export interface FilterOption {
  value: string;
  /** Documents with it, among those the options were counted in. */
  count: number;
}

/**
 * What the filter menu offers for `documents` (the focused folder's): each
 * status and tag with its count. Statuses in lifecycle order, then others A–Z;
 * tags most used first. Chosen values are offered even with no documents, so
 * they can be unchecked.
 */
export function filterOptions(
  documents: readonly DocumentMeta[],
  chosen: MetaFilters = NO_FILTERS,
): { statuses: FilterOption[]; tags: FilterOption[] } {
  const statuses = new Map<string, number>(chosen.statuses.map((s) => [s, 0]));
  const tags = new Map<string, number>(chosen.tags.map((t) => [t, 0]));
  for (const doc of documents) {
    const status = doc.meta?.status;
    if (status != null) statuses.set(status, (statuses.get(status) ?? 0) + 1);
    for (const tag of doc.meta?.tags ?? []) tags.set(tag, (tags.get(tag) ?? 0) + 1);
  }
  // Aliases sit with their kind: "approved" next to "accepted"
  const known = KNOWN_STATUSES as readonly string[];
  const rank = (s: string) => {
    const kind = statusKind(s);
    return kind === "other" ? known.length : known.indexOf(kind);
  };
  const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  return {
    statuses: [...statuses]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => rank(a.value) - rank(b.value) || byName.compare(a.value, b.value)),
    tags: [...tags]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count || byName.compare(a.value, b.value)),
  };
}

/** `filters` with `value` added to (or, when there, removed from) its list. */
export function toggleFilter(filters: MetaFilters, kind: "status" | "tag", value: string): MetaFilters {
  const key = kind === "status" ? "statuses" : "tags";
  const list = filters[key];
  return { ...filters, [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] };
}

// ── Remembered per workspace ──────────────────────────────────────────────────

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v !== "") : [];

/** Saved filters per workspace; unreadable or malformed storage counts as none. */
export function parseSavedFilters(raw: string | null): Map<string, MetaFilters> {
  try {
    const saved: unknown = JSON.parse(raw ?? "{}");
    if (saved === null || typeof saved !== "object" || Array.isArray(saved)) return new Map();
    const map = new Map<string, MetaFilters>();
    for (const [workspace, value] of Object.entries(saved as Record<string, unknown>)) {
      if (value === null || typeof value !== "object") continue;
      const { statuses, tags, unread, branch, waiting } = value as Record<string, unknown>;
      const filters = {
        statuses: strings(statuses),
        tags: strings(tags),
        unread: unread === true,
        branch: branch === true,
        waiting: waiting === true,
      };
      if (hasFilters(filters)) map.set(workspace, filters);
    }
    return map;
  } catch {
    return new Map();
  }
}
