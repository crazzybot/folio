/**
 * notesLayout.ts — Where the notes column's cards go
 * (docs/design/notes-column.md §2): level with their passages, moved down a
 * little where they'd overlap, and collapsed where there are too many: to one
 * line, then to an icon in a wrapping row. The open card is level with its
 * passage, or a line under it, or right under the row its icon is in.
 */

import type { NoteIconKind } from "./noteIcons";

/** Room between two cards. */
const GAP = 8;
/** How far a card may be from its passage before notes collapse: about one card's height, so two on one passage fit. */
export const MAX_DRIFT = 130;
/** An icon's square in a row, and how many are across the column. In step with .row in NotesColumn.module.css. */
export const ROW_ICON = 24;
export const ROW_SLOTS = 12;
/** The label "Passage changed" takes the room of this many icons. */
export const LABEL_SLOTS = 4;

/** A note collapsed to one line. In step with .line in NotesColumn.module.css. */
export const LINE_HEIGHT = 28;

/** How far under its passage the open card may be: room for a line above it, for a note on the row of text before. */
const OPEN_DRIFT = LINE_HEIGHT + GAP;

export interface LayoutNote {
  id: string;
  /** Its passage's first line: the card's highest place. */
  anchor: number;
  /** Its height as a card. */
  height: number;
  /** Its passage isn't in the text any more: it's on its section's heading. */
  detached: boolean;
  /** collapseRank: higher collapses first. */
  rank: number;
}

/** Notes collapsed to icons. */
export interface IconRow {
  top: number;
  ids: string[];
  /** Notes whose passage changed, labelled so: never in one row with others. */
  detached: boolean;
}

export interface NotesLayout {
  /** The cards' tops. */
  tops: Map<string, number>;
  /** The tops of the notes collapsed to one line. A note in neither is only an icon in a row. */
  lines: Map<string, number>;
  rows: IconRow[];
}

/** What collapses first: addressed notes whose passage is gone, then the other addressed ones; last, what the user hasn't read or answered. */
export function collapseRank(kind: NoteIconKind, detached: boolean, fresh: boolean): number {
  if (fresh || kind === "question") return 0;
  if (kind !== "addressed" && kind !== "resolved") return 1;
  return detached ? 3 : 2;
}

/** A row's height, by how many lines its icons wrap to. */
export function rowHeight(count: number, detached: boolean): number {
  return Math.ceil((count + (detached ? LABEL_SLOTS : 0)) / ROW_SLOTS) * ROW_ICON;
}

/** How a note is collapsed; a note that isn't is a card. */
type Collapsed = ReadonlyMap<string, "line" | "icon">;

/** A card, a note's line, or a row of icons. */
interface Unit {
  anchor: number;
  height: number;
  note?: LayoutNote;
  row?: { ids: string[]; detached: boolean };
}

interface Placed extends Unit {
  top: number;
}

const bottomOf = (p: Placed) => p.top + p.height;

/** Cards, lines and rows by their passages: icons near each other share a row, before the cards on the same line. */
function unitsOf(notes: readonly LayoutNote[], collapsed: Collapsed): Unit[] {
  const cards: Unit[] = [];
  const rows: { anchor: number; ids: string[]; detached: boolean }[] = [];
  for (const note of notes) {
    const form = collapsed.get(note.id);
    if (form !== "icon") {
      cards.push({ anchor: note.anchor, height: form === "line" ? LINE_HEIGHT : note.height, note });
      continue;
    }
    const row = rows.filter((r) => r.detached === note.detached).at(-1);
    if (row !== undefined && note.anchor - row.anchor <= MAX_DRIFT) row.ids.push(note.id);
    else rows.push({ anchor: note.anchor, ids: [note.id], detached: note.detached });
  }
  const rowUnits = rows.map((row): Unit => ({ anchor: row.anchor, height: rowHeight(row.ids.length, row.detached), row }));
  return [...rowUnits, ...cards].sort((a, b) => a.anchor - b.anchor);
}

/** Each level with its passage, or under the one above it when they'd overlap; none above `floor`. */
function stack(units: readonly Unit[], floor: number): Placed[] {
  let next = floor;
  return units.map((unit) => {
    const top = Math.max(unit.anchor, next);
    next = top + unit.height + GAP;
    return { ...unit, top };
  });
}

/**
 * The note to collapse further to make room at `end`: of those touching one
 * another up to it, one of the highest rank. All of a rank are lines before
 * the first of them is an icon.
 */
function toCollapse(placed: readonly Placed[], end: number, collapsed: Collapsed): LayoutNote | undefined {
  let start = end;
  while (start > 0 && (placed[start] as Placed).top > (placed[start] as Placed).anchor) start--;
  const isLine = (n: LayoutNote) => collapsed.has(n.id);
  let pick: LayoutNote | undefined;
  for (const { note } of placed.slice(start, end + 1)) {
    if (note === undefined) continue;
    if (pick === undefined || note.rank > pick.rank || (note.rank === pick.rank && isLine(pick) && !isLine(note))) pick = note;
  }
  return pick;
}

/** A note whose passage is gone has no line: its row's label says why it's there. Nor has a card no taller than one. */
const hasLine = (note: LayoutNote) => !note.detached && note.height > LINE_HEIGHT;

/**
 * Collapse notes, from `from`, until `crowded` finds nothing in the way: it
 * gives the units placed, and the index of the one that needs room, or -1.
 */
function collapse(from: Collapsed, crowded: (collapsed: Collapsed) => { placed: readonly Placed[]; at: number }): Collapsed {
  const collapsed = new Map(from);
  const changed = new Set<LayoutNote>();
  for (;;) {
    const { placed, at } = crowded(collapsed);
    if (at === -1) break;
    const note = toCollapse(placed, at, collapsed);
    if (note === undefined) return collapsed;
    collapsed.set(note.id, hasLine(note) && !collapsed.has(note.id) ? "line" : "icon");
    changed.add(note);
  }
  // Collapsing a later one may have made enough room for an earlier one: back
  // to what they were, or to a line, those that matter most first
  for (const note of [...changed].reverse().sort((a, b) => a.rank - b.rank)) {
    const now = collapsed.get(note.id) as "line" | "icon";
    const was = from.get(note.id);
    if (was === undefined) collapsed.delete(note.id);
    else collapsed.set(note.id, was);
    if (crowded(collapsed).at === -1) continue;
    if (now === "icon" && was === undefined && hasLine(note)) {
      collapsed.set(note.id, "line");
      if (crowded(collapsed).at === -1) continue;
    }
    collapsed.set(note.id, now);
  }
  return collapsed;
}

function layoutOf(placed: readonly Placed[], collapsed: Collapsed): NotesLayout {
  const tops = new Map<string, number>();
  const lines = new Map<string, number>();
  const rows: IconRow[] = [];
  for (const { top, note, row } of placed) {
    if (note !== undefined) (collapsed.get(note.id) === "line" ? lines : tops).set(note.id, top);
    if (row !== undefined) rows.push({ top, ...row });
  }
  return { tops, lines, rows };
}

/**
 * Lay out `notes`, in the order of their passages, under `floor` (the
 * request's card, at the top).
 *
 * `open` is the open card, with its height as it is now. It's level with its
 * passage, or up to OPEN_DRIFT under it: cards above that reach further
 * collapse, and those below move down, however far, so opening a card changes as little as it can. Its
 * height in `notes` is its closed one; a new note isn't in them.
 *
 * It takes the place of its line, or of an icon alone in its row. An icon
 * among others, or in a labelled row, stays there, so the others don't move,
 * and the card is under that row.
 */
export function layoutNotes(notes: readonly LayoutNote[], open: LayoutNote | null = null, floor = 0): NotesLayout {
  // With no card open: enough collapsed that none is further than MAX_DRIFT from its passage
  const atRest = collapse(new Map(), (collapsed) => {
    const placed = stack(unitsOf(notes, collapsed), floor);
    return { placed, at: placed.findIndex((p) => p.note !== undefined && p.top - Math.max(p.anchor, floor) > MAX_DRIFT) };
  });
  const resting = unitsOf(notes, atRest);
  if (open === null) return layoutOf(stack(resting, floor), atRest);

  const ownRow = resting.find((u) => u.row?.ids.includes(open.id) === true)?.row;
  const keepsIcon = ownRow !== undefined && (ownRow.detached || ownRow.ids.length > 1);
  const others = notes.filter((n) => n.id !== open.id || keepsIcon);

  const level = Math.max(open.anchor, floor);
  /** What's above the open card, the units after it, and whether a unit above leaves it room. */
  const around = (collapsed: Collapsed) => {
    const units = unitsOf(others, collapsed);
    const own = units.findIndex((u) => u.row?.ids.includes(open.id) === true);
    // Rows can't collapse: the open card's own one is at best right under those before it
    const row = stack(units.slice(0, own + 1).filter((u) => u.row !== undefined), floor).at(-1);
    const lowest = Math.max(level + OPEN_DRIFT, row === undefined ? 0 : bottomOf(row) + GAP);
    const isAbove = (u: Unit, i: number) => i <= own || u.anchor < open.anchor;
    const above = stack(units.filter(isAbove), floor);
    return { above, below: units.filter((u, i) => !isAbove(u, i)), fits: (p: Placed) => bottomOf(p) + GAP <= lowest };
  };

  const collapsed = collapse(atRest, (tried) => {
    const { above, fits } = around(tried);
    const last = above.at(-1);
    return { placed: above, at: last === undefined || fits(last) ? -1 : above.length - 1 };
  });
  const { above, below, fits } = around(collapsed);
  const kept = above.filter(fits);
  const last = kept.at(-1);
  const card: Placed = { anchor: open.anchor, height: open.height, note: open, top: last === undefined ? level : Math.max(level, bottomOf(last) + GAP) };
  // Rows with no room left above the open card go under it
  const under = [...above.filter((p) => !fits(p)), ...below];
  const forms = new Map(collapsed);
  forms.delete(open.id);
  return layoutOf([...kept, card, ...stack(under, bottomOf(card) + GAP)], forms);
}
