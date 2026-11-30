import { describe, expect, it } from "vitest";
import { mostUrgent, passagesOf, samePassages, threadToOpen } from "./passageThreads";
import type { NoteState } from "./types";

describe("passagesOf", () => {
  it("groups highlights at the same text, in the order they were made", () => {
    const spans = new Map([
      ["c", { start: 0, end: 10 }],
      ["a", { start: 0, end: 10 }],
      ["b", { start: 4, end: 10 }],
    ]);
    const passages = passagesOf(spans, ["a", "b", "c", "gone"]);
    expect(passages.get("a")).toEqual(["a", "c"]);
    expect(passages.get("c")).toEqual(["a", "c"]);
    // Overlapping isn't the same passage
    expect(passages.get("b")).toEqual(["b"]);
    // Not found in the text: no passage
    expect(passages.has("gone")).toBe(false);
  });
});

describe("samePassages", () => {
  it("compares the groups", () => {
    const spans = new Map([
      ["a", { start: 0, end: 10 }],
      ["b", { start: 0, end: 10 }],
    ]);
    expect(samePassages(passagesOf(spans, ["a", "b"]), passagesOf(spans, ["a", "b"]))).toBe(true);
    expect(samePassages(passagesOf(spans, ["a", "b"]), passagesOf(spans, ["b", "a"]))).toBe(false);
    expect(samePassages(passagesOf(spans, ["a", "b"]), passagesOf(spans, ["a"]))).toBe(false);
  });
});

describe("threadToOpen", () => {
  const thread = (id: string, state?: NoteState) => ({ id, ...(state === undefined ? {} : { state }) });

  it("opens the newest thread not resolved", () => {
    expect(threadToOpen([thread("a"), thread("b", "sent"), thread("c", "resolved")])?.id).toBe("b");
  });

  it("opens the newest when all are resolved", () => {
    expect(threadToOpen([thread("a", "resolved"), thread("b", "resolved")])?.id).toBe("b");
    expect(threadToOpen([])).toBeUndefined();
  });
});

describe("mostUrgent", () => {
  it("shows what needs the user most", () => {
    expect(mostUrgent(["resolved", "question", "open"])).toBe("question");
    expect(mostUrgent(["sent", "open"])).toBe("open");
    expect(mostUrgent(["private", "resolved"])).toBe("resolved");
  });
});
