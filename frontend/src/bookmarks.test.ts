import { describe, expect, it } from "vitest";
import { bookmarkedDocuments, findBookmark, headingIdentities, headingIndex, sameHeading } from "./bookmarks";
import type { Bookmark, DocumentMeta } from "./types";

const headings = [
  { level: 1, text: "Guide" },
  { level: 2, text: "Install" },
  { level: 3, text: "Install" },
  { level: 2, text: "Install" },
];

describe("headingIdentities", () => {
  it("counts earlier headings with the same text and level", () => {
    expect(headingIdentities(headings).map((h) => h.occurrence)).toEqual([0, 0, 0, 1]);
  });
});

describe("headingIndex", () => {
  it("finds the heading a bookmark points at", () => {
    expect(headingIndex(headings, { text: "Install", level: 2, occurrence: 1 })).toBe(3);
    expect(headingIndex(headings, { text: "Install", level: 3, occurrence: 0 })).toBe(2);
  });

  it("is -1 for a heading that's gone", () => {
    expect(headingIndex(headings, { text: "Install", level: 2, occurrence: 2 })).toBe(-1);
    expect(headingIndex(headings, { text: "Usage", level: 2, occurrence: 0 })).toBe(-1);
  });
});

describe("findBookmark", () => {
  const bookmarks: Bookmark[] = [
    { id: "doc", heading: null, created: "" },
    { id: "h", heading: { text: "Install", level: 2, occurrence: 1 }, created: "" },
  ];

  it("tells the document's bookmark from a heading's", () => {
    expect(findBookmark(bookmarks, null)?.id).toBe("doc");
    expect(findBookmark(bookmarks, { text: "Install", level: 2, occurrence: 1 })?.id).toBe("h");
    expect(findBookmark(bookmarks, { text: "Install", level: 2, occurrence: 0 })).toBeUndefined();
  });

  it("never matches a heading to the document", () => {
    expect(sameHeading(null, { text: "", level: 1, occurrence: 0 })).toBe(false);
  });
});

describe("bookmarkedDocuments", () => {
  const doc = (location: string): DocumentMeta => ({
    id: location,
    filename: location,
    location,
    title: location,
    created: "",
    headings,
  });
  const mark = (id: string, heading: Bookmark["heading"]): Bookmark => ({ id, heading, created: "" });

  it("lists bookmarked documents in list order, their headings in document order", () => {
    const byDoc = new Map([
      ["b.md", { bookmarks: [mark("b1", null)] }],
      ["a.md", { bookmarks: [mark("gone", { text: "Removed", level: 2, occurrence: 0 }), mark("a2", { text: "Install", level: 2, occurrence: 1 }), mark("a1", { text: "Guide", level: 1, occurrence: 0 })] }],
      ["c.md", { bookmarks: [] }],
    ]);
    const listed = bookmarkedDocuments([doc("a.md"), doc("b.md"), doc("c.md")], byDoc);
    expect(listed.map((d) => [d.doc.id, d.bookmark?.id ?? null, d.headings.map((h) => h.id)])).toEqual([
      ["a.md", null, ["a1", "a2", "gone"]],
      ["b.md", "b1", []],
    ]);
  });
});
