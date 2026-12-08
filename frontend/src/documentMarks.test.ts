import { describe, expect, it } from "vitest";
import { documentMarks, documentNoteMessage, hasDocumentMarks, highlightRow, needsYou, needsYouCount } from "./documentMarks";
import type { DocumentMarksInput } from "./documentMarks";
import type { Author, DocumentNote, Highlight } from "./types";

const agent: Author = { kind: "agent", name: "Claude Code" };
const user: Author = { kind: "user" };

const highlight = (id: string, start: number, extra: Partial<Highlight> = {}): Highlight => ({
  id,
  color: "yellow",
  note: null,
  quote: { exact: `passage ${id}`, prefix: "", suffix: "" },
  position: { start, end: start + 10 },
  created: "",
  updated: "",
  ...extra,
});

const reply = (author: Author, text: string) => ({ id: `r-${text}`, author, text, at: "2026-12-08T10:00:00Z" });

const note = (extra: Partial<DocumentNote> = {}): DocumentNote => ({
  text: "Is this ready?",
  requestedStatus: null,
  created: "",
  updated: "",
  ...extra,
});

// Two sections; h0 before the first heading, h3 not found in the text
const answered = highlight("h2", 50, { note: "Why?", state: "sent", replies: [reply(agent, "Because\nof the budget")] });
const base: DocumentMarksInput = {
  highlights: [
    answered,
    highlight("h1", 20, { note: "Check this" }),
    highlight("h0", 5),
    highlight("h3", 90),
    highlight("done", 30, { note: "Old", state: "resolved" }),
  ],
  note: undefined,
  bookmarked: [false, true],
  sections: new Map([
    ["h0", -1],
    ["h1", 0],
    ["h2", 1],
    ["done", 0],
  ]),
};

const shape = (input: Partial<DocumentMarksInput> = {}) =>
  documentMarks({ ...base, ...input }).map((g) => [g.heading, g.rows.map((r) => (needsYou(r) ? `${r.key}!` : r.key))]);

describe("documentMarks", () => {
  it("lists each section's bookmark and highlights in text order, once each, the notes waiting on the reader marked", () => {
    expect(shape()).toEqual([
      ["top", ["h:h0"]],
      [0, ["h:h1"]],
      [1, ["b:1", "h:h2!"]],
      ["unplaced", ["h:h3"]],
    ]);
  });

  it("puts the note on the document first, marked while the agent spoke last on it", () => {
    expect(shape({ note: note({ state: "sent", replies: [reply(agent, "Done")] }) })[0]).toEqual(["top", ["note!", "h:h0"]]);
    expect(shape({ note: note() })[0]).toEqual(["top", ["note", "h:h0"]]);
  });

  it("leaves out resolved notes, and doesn't mark a note the user answered", () => {
    expect(shape({ note: note({ state: "resolved" }) })[0]).toEqual(["top", ["h:h0"]]);
    const replied = { ...answered, replies: [...(answered.replies ?? []), reply(user, "Fine")] };
    expect(shape({ highlights: [replied] })).toEqual([[1, ["b:1", "h:h2"]]]);
  });
});

describe("needsYouCount and hasDocumentMarks", () => {
  it("counts the notes waiting on the reader", () => {
    expect(needsYouCount(base.highlights, undefined)).toBe(1);
    expect(needsYouCount(base.highlights, note({ state: "sent", author: agent }))).toBe(2);
  });

  it("finds nothing to list with only resolved notes and the document's own bookmark", () => {
    const resolved = [highlight("x", 1, { state: "resolved" })];
    expect(hasDocumentMarks(resolved, [{ id: "b", heading: null, created: "" }], undefined)).toBe(false);
    expect(hasDocumentMarks(resolved, [{ id: "b", heading: { text: "A", level: 2, occurrence: 0 }, created: "" }], undefined)).toBe(true);
    expect(hasDocumentMarks([], [], note())).toBe(true);
  });
});

describe("row text", () => {
  it("shows the first line of the latest message", () => {
    expect(highlightRow(answered, "answered")).toEqual({ icon: "answered", quote: "passage h2", message: "Because" });
    expect(highlightRow(highlight("p", 1), null).message).toBe("");
    expect(documentNoteMessage(note({ replies: [reply(agent, "**Changed** it")] }))).toBe("Changed it");
    expect(documentNoteMessage(note())).toBe("Is this ready?");
  });
});
