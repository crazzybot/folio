import { describe, expect, it } from "vitest";
import { collapseRank, layoutNotes, LINE_HEIGHT, MAX_DRIFT, ROW_ICON, rowHeight } from "./notesLayout";
import type { LayoutNote, NotesLayout } from "./notesLayout";

const note = (id: string, anchor: number, over: Partial<LayoutNote> = {}): LayoutNote => ({
  id,
  anchor,
  height: 100,
  detached: false,
  rank: 1,
  ...over,
});
const pile = (n: number, anchor: number) => Array.from({ length: n }, (_, i) => note(`p${i}`, anchor, { detached: true, rank: 3 }));
const tops = (layout: NotesLayout) => Object.fromEntries(layout.tops);
const icons = (layout: NotesLayout) => layout.rows.flatMap((r) => r.ids);

/** Nothing overlaps. */
function expectApart(layout: NotesLayout, heights: Record<string, number> = {}): void {
  const boxes = [
    ...[...layout.tops].map(([id, top]) => ({ top, bottom: top + (heights[id] ?? 100) })),
    ...[...layout.lines.values()].map((top) => ({ top, bottom: top + LINE_HEIGHT })),
    ...layout.rows.map((r) => ({ top: r.top, bottom: r.top + rowHeight(r.ids.length, r.detached) })),
  ].sort((a, b) => a.top - b.top);
  boxes.slice(1).forEach((box, i) => expect(box.top).toBeGreaterThanOrEqual((boxes[i] as { bottom: number }).bottom));
}

describe("layoutNotes", () => {
  it("puts each card level with its passage when there's room", () => {
    expect(layoutNotes([note("a", 0), note("b", 200), note("c", 400)])).toEqual({ tops: new Map([["a", 0], ["b", 200], ["c", 400]]), lines: new Map(), rows: [] });
  });

  it("moves a card down a little under the one above it", () => {
    const layout = layoutNotes([note("a", 0), note("b", 10), note("c", 400)]);
    expect(tops(layout)).toEqual({ a: 0, b: 108, c: 400 });
    expect(layout.rows).toEqual([]);
  });

  it("collapses a pile on a heading, so the next passage's card stays by it", () => {
    const layout = layoutNotes([...pile(20, 0), note("next", 200)]);
    expect(layout.rows).toHaveLength(1);
    expect(layout.rows[0]).toMatchObject({ top: 0, detached: true });
    expect((layout.tops.get("next") ?? Infinity) - 200).toBeLessThanOrEqual(MAX_DRIFT);
    // Every note is there once, as a card or an icon
    expect([...icons(layout), ...layout.tops.keys()].sort()).toEqual([...pile(20, 0).map((n) => n.id), "next"].sort());
    expectApart(layout);
  });

  it("collapses the notes that need the user least first", () => {
    const layout = layoutNotes([note("question", 0, { rank: 0 }), note("done", 0, { rank: 2 }), note("sent", 0), note("orphan", 0, { rank: 3, detached: true })]);
    expect(icons(layout)).toEqual(expect.arrayContaining(["orphan", "done"]));
    expect(layout.tops.has("question")).toBe(true);
  });

  it("keeps notes whose passage changed in a row of their own", () => {
    const layout = layoutNotes([...pile(5, 0), ...Array.from({ length: 5 }, (_, i) => note(`n${i}`, 0, { rank: 2 }))]);
    for (const row of layout.rows) expect(row.ids.every((id) => id.startsWith("p") === row.detached)).toBe(true);
    expect(layout.rows).toHaveLength(2);
    expectApart(layout);
  });

  it("puts a new note by its passage, collapsing only the cards in its place", () => {
    const notes = [note("far", 0), note("a", 300), note("b", 320), note("below", 480)];
    const layout = layoutNotes(notes, note("new", 440, { height: 220 }));
    expect(tops(layout)).toMatchObject({ far: 0, b: 336, new: 444, below: 672 });
    expect([...layout.lines.keys()]).toEqual(["a"]);
    expect(layout.rows).toEqual([]);
    expectApart(layout, { new: 220 });
    // Closed: as before
    expect(layoutNotes(notes).rows).toEqual([]);
  });

  it("doesn't collapse the cards an open one pushes down", () => {
    const layout = layoutNotes([note("a", 0), note("b", 200), note("c", 400)], note("a", 0, { height: 900 }));
    expect(tops(layout)).toEqual({ a: 0, b: 908, c: 1016 });
    expect(layout.rows).toEqual([]);
  });

  it("opens a note level with its passage over the others on it, which move down", () => {
    const layout = layoutNotes([note("a", 50), note("b", 50)], note("b", 50, { height: 300 }));
    expect(tops(layout)).toEqual({ b: 50, a: 358 });
  });

  it("puts a row with no room above the open card under it", () => {
    const layout = layoutNotes([...pile(20, 0)], note("new", 10, { height: 200 }));
    expect(layout.tops.get("new")).toBe(10);
    expect(layout.rows[0]?.top).toBeGreaterThanOrEqual(210);
    expectApart(layout, { new: 200 });
  });

  it("leaves the row in place when one of its icons is opened", () => {
    const notes = pile(20, 100);
    const before = layoutNotes(notes);
    const id = before.rows[0]?.ids[3] as string;
    const layout = layoutNotes(notes, note(id, 100, { height: 400, detached: true, rank: 3 }));
    expect(layout.rows).toEqual(before.rows);
    expect(layout.tops.get(id)).toBe(100 + 2 * ROW_ICON + 8);
    expectApart(layout, { [id]: 400 });
  });

  it("collapses a note to one line before an icon", () => {
    const notes = [note("a", 0, { height: 160 }), note("b", 24, { height: 160 })];
    const layout = layoutNotes(notes);
    expect(layout).toEqual({ tops: new Map([["b", LINE_HEIGHT + 8]]), lines: new Map([["a", 0]]), rows: [] });
    // Opened, the card takes the line's place
    const opened = layoutNotes(notes, note("a", 0, { height: 400 }));
    expect(tops(opened)).toEqual({ a: 0, b: 408 });
    expect(opened.lines.size).toBe(0);
  });

  it("keeps the note on the row of text before the open one as a line above it", () => {
    const layout = layoutNotes([note("a", 0), note("b", 22)], note("b", 22, { height: 400 }));
    expect(layout).toEqual({ tops: new Map([["b", LINE_HEIGHT + 8]]), lines: new Map([["a", 0]]), rows: [] });
  });

  it("collapses lines to icons when they still don't fit", () => {
    const layout = layoutNotes(Array.from({ length: 8 }, (_, i) => note(`n${i}`, 0)));
    expect(icons(layout).length).toBeGreaterThan(0);
    expect(layout.lines.size).toBeGreaterThan(0);
    // The last one pushes nothing down: it's still a card
    expect(layout.tops.has("n7")).toBe(true);
    for (const top of [...layout.lines.values(), ...layout.tops.values()]) expect(top).toBeLessThanOrEqual(MAX_DRIFT);
    expectApart(layout);
  });

  it("replaces an icon alone in its row by its open card", () => {
    // Too short to have a line, so it's an icon
    const notes = [note("a", 0, { height: LINE_HEIGHT, rank: 2 }), note("b", 0, { height: 90 }), note("c", 0)];
    expect(icons(layoutNotes(notes))).toEqual(["a"]);
    const layout = layoutNotes(notes, note("a", 0, { height: 400, rank: 2 }));
    expect(layout.rows).toEqual([]);
    expect(layout.tops.get("a")).toBe(0);
  });

  it("opens an icon among others under its row, whichever passage it's on", () => {
    const notes = Array.from({ length: 12 }, (_, i) => note(`n${i}`, i * 4));
    const before = layoutNotes(notes);
    const row = before.rows[0];
    expect(row?.ids.length).toBeGreaterThan(1);
    for (const id of row?.ids ?? []) {
      const layout = layoutNotes(notes, note(id, notes.find((n) => n.id === id)?.anchor ?? 0, { height: 400 }));
      const own = layout.rows.find((r) => r.ids.includes(id));
      expect(own?.top).toBe(row?.top);
      expect(layout.tops.get(id)).toBeGreaterThanOrEqual((own?.top ?? Infinity) + ROW_ICON);
      expectApart(layout, { [id]: 400 });
    }
  });

  it("keeps everything under the request's card", () => {
    const layout = layoutNotes([note("a", 0)], note("a", 0), 40);
    expect(tops(layout)).toEqual({ a: 40 });
  });
});

describe("collapseRank", () => {
  it("orders notes by how little they need the user", () => {
    const ranks = [
      collapseRank("addressed", true, false),
      collapseRank("addressed", false, false),
      collapseRank("sent", true, false),
      collapseRank("question", true, false),
    ];
    expect(ranks).toEqual([3, 2, 1, 0]);
    expect(collapseRank("addressed", true, true)).toBe(0);
  });
});
