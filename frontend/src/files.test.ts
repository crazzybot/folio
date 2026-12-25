import { describe, expect, it } from "vitest";
import { countLines, fileAddress, fileFromAddress, fileRows, foldersAbove, formatSize, languageOf, shownFolders } from "./files";
import type { FileEntry } from "./types";

const entry = (location: string, kind: FileEntry["kind"] = "file"): FileEntry => ({ name: location.split("/").pop() ?? "", location, kind });

describe("the tree", () => {
  const folders = new Map([
    ["", [entry("src", "folder"), entry("a.ts")]],
    ["src", [entry("src/deep", "folder"), entry("src/b.ts")]],
    ["src/deep", [entry("src/deep/c.ts")]],
  ]);
  const rows = (expanded: string[], root = "") => fileRows(folders, new Set(expanded), root).map((r) => `${r.level} ${r.entry.location}`);

  it("shows the entries of expanded folders under them", () => {
    expect(rows([])).toEqual(["0 src", "0 a.ts"]);
    expect(rows(["src", "src/deep"])).toEqual(["0 src", "1 src/deep", "2 src/deep/c.ts", "1 src/b.ts", "0 a.ts"]);
    expect(rows(["src/deep"], "src")).toEqual(["0 src/deep", "1 src/deep/c.ts", "0 src/b.ts"]);
  });

  it("reads only folders whose parents are expanded", () => {
    expect(shownFolders(new Set(["src/deep"]), "")).toEqual([""]);
    expect(shownFolders(new Set(["src/deep", "src"]), "")).toEqual(["", "src", "src/deep"]);
    expect(shownFolders(new Set(["src/deep", "docs", "src-old"]), "src")).toEqual(["src", "src/deep"]);
  });

  it("knows the folders above a file", () => {
    expect(foldersAbove("a/b/c.ts")).toEqual(["a", "a/b"]);
    expect(foldersAbove("c.ts")).toEqual([]);
  });
});

describe("a file's address", () => {
  it("goes there and back, whatever the name", () => {
    for (const location of ["src/a.ts", "a b/ü&c=#1?.txt", "<img onerror=x>.ts", "100%.md"]) {
      const url = new URL(fileAddress(location), "http://x");
      expect(fileFromAddress(url)).toBe(location);
    }
  });
  it("isn't a document's", () => {
    expect(fileFromAddress({ pathname: "/doc/1", search: "?path=a" })).toBeNull();
    expect(fileFromAddress({ pathname: "/file", search: "" })).toBeNull();
  });
});

it("writes sizes", () => {
  expect([1, 840, 12_800, 3 * 1024 * 1024, 250 * 1024 * 1024].map(formatSize)).toEqual(["1 byte", "840 bytes", "12.5 KB", "3 MB", "250 MB"]);
});

it("finds a language", () => {
  expect(["a.ts", "a.b.PY", "Makefile", "x.vue", "LICENSE"].map(languageOf)).toEqual(["ts", "py", "makefile", "xml", null]);
});

it("counts lines as an editor does", () => {
  expect(["", "a", "a\n", "a\r\nb", "a\n\n"].map(countLines)).toEqual([1, 1, 1, 2, 2]);
});
