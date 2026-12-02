import { beforeEach, describe, expect, it } from "vitest";
import {
  findReadingOffset,
  forgetReadingPositions,
  readingPositionForEntry,
  rememberReadingPosition,
} from "./readingPosition";
import type { ReadingPosition } from "./readingPosition";

describe("findReadingOffset", () => {
  const text = "Intro. The first part. Some more. The second part. The end.";

  it("keeps the offset when the text there is the same", () => {
    const offset = text.indexOf("The second");
    expect(findReadingOffset(text, { offset, context: "The second part" })).toBe(offset);
  });

  it("follows the text when the document changed above it", () => {
    const offset = text.indexOf("The second");
    const edited = "A new paragraph at the top. " + text;
    expect(findReadingOffset(edited, { offset, context: "The second part" })).toBe(edited.indexOf("The second"));
  });

  it("takes the nearest of several places with the same text", () => {
    const repeated = "part. ".repeat(10);
    expect(findReadingOffset(repeated, { offset: 31, context: "part." })).toBe(30);
    expect(findReadingOffset(repeated, { offset: 34, context: "part." })).toBe(36);
  });

  it("keeps the same offset when the text is gone, within the document", () => {
    expect(findReadingOffset(text, { offset: 10, context: "not in it" })).toBe(10);
    expect(findReadingOffset("Short.", { offset: 40, context: "not in it" })).toBe(5);
  });

  it("finds nothing in a document without text", () => {
    expect(findReadingOffset("", { offset: 0, context: "" })).toBeNull();
  });
});

describe("remembered positions", () => {
  const at = (offset: number): ReadingPosition => ({ atTop: false, offset, context: "", fromMiddle: 0 });

  beforeEach(() => forgetReadingPositions());

  it("keeps the last position of each history entry", () => {
    rememberReadingPosition("entry-1", at(10));
    rememberReadingPosition("entry-2", at(20));
    rememberReadingPosition("entry-1", at(30));
    expect(readingPositionForEntry("entry-1")?.offset).toBe(30);
    expect(readingPositionForEntry("entry-2")?.offset).toBe(20);
    expect(readingPositionForEntry("entry-3")).toBeNull();
  });

  it("forgets the entries left longest ago", () => {
    for (let i = 0; i < 201; i++) rememberReadingPosition(`entry-${i}`, at(i));
    expect(readingPositionForEntry("entry-0")).toBeNull();
    expect(readingPositionForEntry("entry-1")?.offset).toBe(1);
    // Left again: no longer the oldest
    rememberReadingPosition("entry-1", at(100));
    rememberReadingPosition("entry-new", at(0));
    expect(readingPositionForEntry("entry-1")?.offset).toBe(100);
    expect(readingPositionForEntry("entry-2")).toBeNull();
  });
});
