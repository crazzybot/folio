import { describe, expect, it } from "vitest";
import { documentInlinePath, messageInlinePath, noteInAnchor, parseCodeReference, resolveMessageLink } from "./messageLinks";

const IDS = new Map([
  ["docs/a.md", "a"],
  ["docs/my notes.md", "n"],
  ["README.md", "r"],
]);

describe("parseCodeReference", () => {
  it("takes a path with a line or lines", () => {
    expect(parseCodeReference("src/board.ts:41-48")).toEqual({ location: "src/board.ts", lines: { start: 41, end: 48 } });
    expect(parseCodeReference("./Makefile:3")).toEqual({ location: "Makefile", lines: { start: 3, end: 3 } });
  });

  it.each([
    "src/board.ts",
    "src/board.ts:0",
    "src/board.ts:9-3",
    "src/board.ts:41:7",
    "see src/board.ts:41 there",
    "src/board.ts:41\n",
    "/etc/hosts:1",
    "~/x.sh:1",
    "../x.ts:1",
    "src/../../x.ts:1",
    "C:\\x.ts:1",
    "https://example.com:80",
    "",
  ])("refuses %j", (text) => {
    expect(parseCodeReference(text)).toBeNull();
  });
});

describe("resolveMessageLink", () => {
  const resolve = (href: string) => resolveMessageLink(href, IDS, "/work/repo");

  it("finds a document, its heading, a note or lines", () => {
    expect(resolve("docs/a.md")).toEqual({ kind: "document", id: "a", anchor: null });
    expect(resolve("docs/a.md#decisions")).toEqual({ kind: "document", id: "a", anchor: "decisions" });
    expect(resolve("docs/a.md#note-58a2c8ed")).toEqual({ kind: "document", id: "a", anchor: "note-58a2c8ed" });
    expect(resolve("docs/a.md:42-48")).toEqual({ kind: "document", id: "a", anchor: null, lines: { start: 42, end: 48 } });
  });

  it("finds a document by its absolute path in this workspace only", () => {
    expect(resolve("/work/repo/docs/a.md#decisions")).toMatchObject({ id: "a", anchor: "decisions" });
    expect(resolve("/work/repo/docs/my%20notes.md")).toMatchObject({ id: "n" });
    expect(resolve("/work/repo/docs/a.md:42")).toMatchObject({ id: "a", lines: { start: 42, end: 42 } });
    expect(resolve("/work/other/docs/a.md")).toBeNull();
  });

  it.each([
    "https://example.com/docs/a.md",
    "//example.com/a.md",
    "mailto:a@example.com",
    "javascript:alert(1)",
    "file:///etc/hosts",
    "docs/report.pdf",
    "src/board.ts:41",
    "docs/missing.md",
    "../docs/a.md",
    "#decisions",
    "",
    "%E0%A4%A",
  ])("opens nothing for %j", (href) => {
    expect(resolve(href)).toBeNull();
  });
});

describe("documentInlinePath", () => {
  const path = (text: string) => documentInlinePath(text, "docs/design/x.md", IDS);

  it("finds a document from the root, then from the document's folder", () => {
    expect(path("docs/a.md")).toEqual({ kind: "document", id: "a", anchor: null });
    expect(path("../a.md:4-8")).toEqual({ kind: "document", id: "a", anchor: null, lines: { start: 4, end: 8 } });
    expect(path("README.md")).toMatchObject({ id: "r" });
    expect(documentInlinePath("a.md", "docs/b.md", IDS)).toMatchObject({ id: "a" });
  });

  it("says where to look for any other file", () => {
    expect(path("src/board.ts")).toEqual({ kind: "files", locations: ["src/board.ts", "docs/design/src/board.ts"] });
    expect(path("./x.ts:3")).toEqual({ kind: "files", locations: ["docs/design/x.ts"], lines: { start: 3, end: 3 } });
    expect(documentInlinePath("src/board.ts", "README.md", IDS)).toEqual({ kind: "files", locations: ["src/board.ts"] });
  });

  it.each(["primary", "npm test", "src/", "/etc/hosts", "~/x.sh", "../../../x.ts", "https://example.com/a.md", "src/*.ts", "C:\\x.ts", "a.ts\n", ""])(
    "refuses %j",
    (text) => {
      expect(path(text)).toBeNull();
    },
  );
});

describe("messageInlinePath", () => {
  it("needs the lines", () => {
    expect(messageInlinePath("src/board.ts", IDS)).toBeNull();
    expect(messageInlinePath("docs/a.md", IDS)).toBeNull();
    expect(messageInlinePath("src/board.ts:41", IDS)).toEqual({ kind: "files", locations: ["src/board.ts"], lines: { start: 41, end: 41 } });
  });
});

describe("noteInAnchor", () => {
  it("tells a note's id from a heading", () => {
    expect(noteInAnchor("note-58a2c8ed")).toBe("58a2c8ed");
    expect(noteInAnchor("note-taking")).toBeNull();
    expect(noteInAnchor("note-58a2c8ed-1")).toBeNull();
    expect(noteInAnchor(null)).toBeNull();
  });
});
