/**
 * documentSort.ts — The Documents list's orders (docs/design/document-sort.md):
 * by title as the row shows it, by when the file changed, by file name
 * (the list's order before), or by status in its lifecycle order.
 * Folders aren't sorted here: they stay by name in every order.
 */

import { documentNumber, titleWithoutNumber } from "./docNumber";
import { KNOWN_STATUSES, statusKind } from "./status";
import type { DocumentMeta } from "./types";

export type DocumentSort = "title" | "modified" | "name" | "status";

export const DOCUMENT_SORTS: readonly { value: DocumentSort; label: string }[] = [
  { value: "title", label: "Title" },
  { value: "modified", label: "Modified" },
  { value: "name", label: "File name" },
  { value: "status", label: "Status" },
];

/** A stored value, or the default: the file name, the order the list had before. */
export function parseDocumentSort(value: string | null): DocumentSort {
  return DOCUMENT_SORTS.some((s) => s.value === value) ? (value as DocumentSort) : "name";
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** The title as the row reads: a numbered document's number first ("0007 Use SQLite"). */
function shownTitle(doc: DocumentMeta): string {
  const number = documentNumber(doc.filename);
  return number === null ? doc.title : `${number} ${titleWithoutNumber(doc.title, number)}`;
}

const byName = (a: DocumentMeta, b: DocumentMeta) => collator.compare(a.location, b.location);
const byTitle = (a: DocumentMeta, b: DocumentMeta) => collator.compare(shownTitle(a), shownTitle(b)) || byName(a, b);

/** Known statuses by their place in the lifecycle, then other words by name, then none. */
function statusRank(doc: DocumentMeta): [number, string] {
  const status = doc.meta?.status;
  if (status === undefined || status === null) return [KNOWN_STATUSES.length + 1, ""];
  const kind = statusKind(status);
  return kind === "other" ? [KNOWN_STATUSES.length, status] : [KNOWN_STATUSES.indexOf(kind), ""];
}

function byStatus(a: DocumentMeta, b: DocumentMeta): number {
  const [ra, wa] = statusRank(a);
  const [rb, wb] = statusRank(b);
  return ra - rb || collator.compare(wa, wb) || byTitle(a, b);
}

/** Newest first; a document without a time (an older app's scan) goes last. */
function byModified(a: DocumentMeta, b: DocumentMeta): number {
  const ta = a.modified === undefined ? -Infinity : Date.parse(a.modified);
  const tb = b.modified === undefined ? -Infinity : Date.parse(b.modified);
  return ta === tb ? byTitle(a, b) : tb > ta ? 1 : -1;
}

/** How `sort` orders two documents. */
export function compareDocuments(sort: DocumentSort): (a: DocumentMeta, b: DocumentMeta) => number {
  switch (sort) {
    case "title":
      return byTitle;
    case "modified":
      return byModified;
    case "status":
      return byStatus;
    case "name":
      return byName;
  }
}
