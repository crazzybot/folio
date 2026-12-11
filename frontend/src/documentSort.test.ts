import { describe, expect, it } from "vitest";
import { compareDocuments, parseDocumentSort } from "./documentSort";
import { buildDocumentTree } from "./documentTree";
import type { TreeNode } from "./documentTree";
import type { DocumentMeta } from "./types";

const doc = (location: string, title: string, extra: Partial<DocumentMeta> = {}): DocumentMeta => ({
  id: location,
  filename: location.split("/").pop() ?? location,
  location,
  title,
  created: "",
  headings: [],
  ...extra,
});

const status = (s: string) => ({ meta: { status: s, statusDetail: null } }) as Partial<DocumentMeta>;
const sorted = (docs: DocumentMeta[], sort: Parameters<typeof compareDocuments>[0]) =>
  [...docs].sort(compareDocuments(sort)).map((d) => d.location);

describe("compareDocuments", () => {
  const sending = doc("sending-notes.md", "Sending notes", { modified: "2026-12-01T00:00:00Z", ...status("implemented") });
  const request = doc("request-answers.md", "Request answers", { modified: "2026-12-11T00:00:00Z", ...status("draft") });
  const about = doc("about.md", "Zebra", { modified: "2026-12-05T00:00:00Z" });
  const custom = doc("custom.md", "Custom", { ...status("parked") });

  it("orders by the title the row shows", () => {
    expect(sorted([sending, request, about], "title")).toEqual(["request-answers.md", "sending-notes.md", "about.md"]);
  });

  it("puts a numbered document's number first, in numeric order", () => {
    const adrs = [doc("0010-cache.md", "ADR 10: Cache"), doc("0002-sqlite.md", "Use SQLite"), doc("0001-hmac.md", "HMAC")];
    expect(sorted(adrs, "title")).toEqual(["0001-hmac.md", "0002-sqlite.md", "0010-cache.md"]);
  });

  it("orders by file name, as before", () => {
    expect(sorted([sending, request, about], "name")).toEqual(["about.md", "request-answers.md", "sending-notes.md"]);
  });

  it("puts the newest first, and documents without a time last", () => {
    expect(sorted([sending, custom, request, about], "modified")).toEqual(["request-answers.md", "about.md", "sending-notes.md", "custom.md"]);
  });

  it("orders by the lifecycle, then other statuses, then none", () => {
    expect(sorted([about, custom, sending, request], "status")).toEqual(["request-answers.md", "sending-notes.md", "custom.md", "about.md"]);
  });

  it("starts on the file name for a missing or unknown stored value", () => {
    expect(parseDocumentSort(null)).toBe("name");
    expect(parseDocumentSort("size")).toBe("name");
    expect(parseDocumentSort("title")).toBe("title");
  });
});

describe("the tree, sorted", () => {
  const names = (nodes: readonly TreeNode[]): string[] =>
    nodes.flatMap((n) => (n.kind === "folder" ? [`${n.label}/`, ...names(n.children)] : [n.doc.title]));

  it("orders each folder's documents, and keeps folders by name", () => {
    const docs = [
      doc("specs/b-spec.md", "Alpha"),
      doc("specs/a-spec.md", "Beta"),
      doc("notes/z.md", "Note"),
      doc("top.md", "Top"),
      doc("a-top.md", "Zed"),
    ];
    expect(names(buildDocumentTree(docs, new Map(), compareDocuments("title")))).toEqual([
      "notes/",
      "Note",
      "specs/",
      "Alpha",
      "Beta",
      "Top",
      "Zed",
    ]);
  });
});
