/**
 * documentMarks.ts — The open document's marks as its Marks drop-down lists
 * them (docs/design/marks-dropdown.md): the note on the document, then each
 * section's heading bookmark and highlights in text order, under the
 * section's heading. The notes the agent spoke last on are marked where
 * they are, not listed apart. Resolved notes are left out, as the counts
 * leave them out.
 */

import { answeredBy, isCounted, latestShown, loopKind, noteFilterOf, noteText, plainMarkdown, stateOf } from "./sending";
import type { NoteIconKind } from "./noteIcons";
import { latestMessage } from "./threads";
import type { Bookmark, DocumentNote, Highlight } from "./types";

export type DocumentMarkRow =
  | { kind: "note"; key: string; note: DocumentNote }
  | { kind: "highlight"; key: string; highlight: Highlight }
  /** A bookmarked heading, by position in the outline. */
  | { kind: "bookmark"; key: string; heading: number };

export interface DocumentMarkGroup {
  key: string;
  /**
   * The section's heading, by position in the outline; "top" for the note
   * on the document and what comes before the first heading; "unplaced"
   * for highlights not found in the text.
   */
  heading: number | "top" | "unplaced";
  rows: DocumentMarkRow[];
}

/**
 * Whether a row is a note the agent spoke last on, waiting on the reader
 * until they reply or resolve it: marked in the list, and counted on its button.
 */
export function needsYou(row: DocumentMarkRow): boolean {
  if (row.kind === "bookmark") return false;
  return answeredBy(row.kind === "note" ? row.note : row.highlight) !== null;
}

/** The document's note, unless it's resolved. */
function listedNote(note: DocumentNote | undefined): note is DocumentNote {
  return note !== undefined && stateOf(note) !== "resolved";
}

/** How many of the document's notes wait on the reader: the Marks button's count. */
export function needsYouCount(highlights: readonly Highlight[], note: DocumentNote | undefined): number {
  return highlights.filter((h) => answeredBy(h) !== null).length + (note !== undefined && answeredBy(note) !== null ? 1 : 0);
}

/** Whether the drop-down has anything to list. */
export function hasDocumentMarks(highlights: readonly Highlight[], bookmarks: readonly Bookmark[], note: DocumentNote | undefined): boolean {
  return listedNote(note) || highlights.some(isCounted) || bookmarks.some((b) => b.heading !== null);
}

export interface DocumentMarksInput {
  highlights: readonly Highlight[];
  note: DocumentNote | undefined;
  /** Whether each outline heading is bookmarked, by position. */
  bookmarked: readonly boolean[];
  /** Each placed highlight's section: its heading's position in the outline, -1 before the first. */
  sections: ReadonlyMap<string, number>;
}

export function documentMarks({ highlights, note, bookmarked, sections }: DocumentMarksInput): DocumentMarkGroup[] {
  const shown = highlights.filter(isCounted).sort((a, b) => a.position.start - b.position.start);
  const noteRow: DocumentMarkRow | null = listedNote(note) ? { kind: "note", key: "note", note } : null;

  const top: DocumentMarkRow[] = noteRow === null ? [] : [noteRow];
  const bySection = new Map<number, DocumentMarkRow[]>();
  const unplaced: DocumentMarkRow[] = [];
  bookmarked.forEach((on, i) => {
    if (on) bySection.set(i, [{ kind: "bookmark", key: `b:${i}`, heading: i }]);
  });
  for (const h of shown) {
    const row: DocumentMarkRow = { kind: "highlight", key: `h:${h.id}`, highlight: h };
    const section = sections.get(h.id);
    if (section === undefined) unplaced.push(row);
    else if (section < 0) top.push(row);
    else bySection.set(section, [...(bySection.get(section) ?? []), row]);
  }

  return [
    ...(top.length > 0 ? [{ key: "top", heading: "top" as const, rows: top }] : []),
    ...[...bySection]
      .sort(([a], [b]) => a - b)
      .map(([heading, rows]) => ({ key: `s:${heading}`, heading, rows })),
    ...(unplaced.length > 0 ? [{ key: "unplaced", heading: "unplaced" as const, rows: unplaced }] : []),
  ];
}

/** A text's first line, for a row cut to one line. */
export function firstLine(text: string | null | undefined): string {
  return (text ?? "").trim().split("\n", 1)[0]?.trim() ?? "";
}

/** A highlight's row: its icon (null for a highlight without a note), quote, and the latest message in its thread. */
export function highlightRow(h: Highlight, icon: NoteIconKind | null): { icon: NoteIconKind | null; quote: string; message: string } {
  return { icon, quote: firstLine(h.quote.exact), message: firstLine(latestShown(h)?.text ?? noteText(h)) };
}

/** The note on the document's icon: answered or a question while the agent spoke last, else where it is in the loop. */
export function documentNoteIcon(note: DocumentNote, status: string | null | undefined): NoteIconKind {
  return answeredBy(note) !== null ? loopKind(note) : noteFilterOf(note, status);
}

/** The latest message on the note on the document: its last reply, else its comment. */
export function documentNoteMessage(note: DocumentNote): string {
  const latest = latestMessage(note, note.text ?? "");
  if (latest === null) return firstLine(note.text);
  return firstLine(latest.fromOthers ? plainMarkdown(latest.text) : latest.text);
}
