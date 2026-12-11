import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  countTasks,
  extractHeadings,
  extractMeta,
  findDocument,
  scanAttachments,
  scanWorkspace,
  splitFrontMatter,
  stableId,
  wikiLinkText,
} from "../src/scanner";
import { FIXTURES, SKIP, WORKSPACE } from "./fixtures";

const expected = JSON.parse(readFileSync(path.join(FIXTURES, "expected-scan.json"), "utf8"));

describe("scanWorkspace", () => {
  it("matches the shared expected output", async () => {
    const docs = await scanWorkspace(WORKSPACE, SKIP);
    const comparable = docs.map(({ id, filename, location, title, headings, meta }) => ({
      id,
      filename,
      location,
      title,
      headings,
      ...(meta === undefined ? {} : { meta }),
    }));
    expect(comparable).toEqual(expected.documents);
  });

  it("caps the depth", async () => {
    const docs = await scanWorkspace(WORKSPACE, { ...SKIP, maxDepth: 1 });
    expect(docs.map((d) => d.location)).not.toContain("docs/guides/setup.markdown");
    expect(docs.map((d) => d.location)).toContain("docs/plain.md");
  });

  it("returns nothing for a missing workspace", async () => {
    expect(await scanWorkspace(path.join(WORKSPACE, "nope"))).toEqual([]);
  });

  it("gives each document the time its file was modified", async () => {
    const docs = await scanWorkspace(WORKSPACE, SKIP);
    const doc = docs[0];
    if (doc === undefined) throw new Error("no documents");
    // Within a millisecond: stat's mtime and the scanner's Date from mtimeMs can round a fraction differently
    const mtime = statSync(path.join(WORKSPACE, doc.location)).mtimeMs;
    expect(Math.abs(Date.parse(doc.modified ?? "") - mtime)).toBeLessThan(1);
  });
});

describe("scanAttachments", () => {
  it("matches the shared expected output", async () => {
    expect(await scanAttachments(WORKSPACE, SKIP)).toEqual(expected.attachments);
  });
});

describe("findDocument", () => {
  it("returns a document's content by id", async () => {
    const found = await findDocument(WORKSPACE, stableId("docs/plain.md"), SKIP);
    expect(found?.content).toBe("No headings here.\nSecond line.\n");
  });

  it("doesn't serve unknown ids, skipped folders or symlinks leaving the workspace", async () => {
    for (const location of ["nope.md", "node_modules/pkg/readme.md", "docs/outside-link.md"]) {
      expect(await findDocument(WORKSPACE, stableId(location), SKIP)).toBeNull();
    }
  });
});

const metaCases: { name: string; text: string; meta: unknown }[] = JSON.parse(
  readFileSync(path.join(FIXTURES, "meta-cases.json"), "utf8"),
);

describe("extractMeta", () => {
  it.each(metaCases)("$name", ({ text, meta }) => {
    expect(extractMeta(text)).toEqual(meta);
  });
});

describe("splitFrontMatter", () => {
  it("separates front matter and reads its title", () => {
    expect(splitFrontMatter('---\ntitle: "Quoted"\ntags: [x]\n---\nBody')).toEqual({ body: "Body", title: "Quoted" });
    expect(splitFrontMatter("---\ncreated: 1\n...\nBody")).toEqual({ body: "Body", title: null });
    expect(splitFrontMatter("---\n---\nBody")).toEqual({ body: "Body", title: null });
  });

  it("leaves text without front matter alone", () => {
    expect(splitFrontMatter("Text\n---\nmore")).toEqual({ body: "Text\n---\nmore", title: null });
    expect(splitFrontMatter("---\nnever closed")).toEqual({ body: "---\nnever closed", title: null });
  });
});

describe("wikiLinkText", () => {
  it.each([
    ["Note", "Note"],
    ["Note|alias", "alias"],
    ["Note#Heading", "Note > Heading"],
    ["#Heading", "Heading"],
    ["Note#^block", "Note"],
    ["folder/Note|  spaced  ", "spaced"],
  ])("[[%s]] reads %j", (inner, text) => {
    expect(wikiLinkText(inner)).toBe(text);
  });
});

describe("extractHeadings", () => {
  it("skips fenced code and front matter, and strips inline syntax", () => {
    const text = "---\n# not: a heading\n---\n# A *b* `c`\n```\n# no\n```\n## [Link](x) and [[N|alias]] ##\n####### seven\n#\n";
    expect(extractHeadings(text)).toEqual([
      { level: 1, text: "A b c" },
      { level: 2, text: "Link and alias" },
    ]);
  });

  it("reads one-line HTML headings", () => {
    const text = '<h1 align="center">A <em>b</em></h1>\n<H3>c</H3>\n<h2>unclosed\n<h7>no</h7>\n';
    expect(extractHeadings(text)).toEqual([
      { level: 1, text: "A b" },
      { level: 3, text: "c" },
    ]);
  });
});

describe("countTasks", () => {
  const counted = (text: string) => countTasks(text);

  it("counts task list items, ticked and all", () => {
    expect(counted("- [ ] a\n- [x] b\n* [X] c\n+ [ ] d\n1. [ ] e\n2) [x] f\n")).toEqual({ done: 3, total: 6 });
  });

  it("is null without tasks", () => {
    expect(counted("# Title\n\n- a list\n")).toBeNull();
  });

  it("counts nested items and items in quotes", () => {
    expect(counted("- [ ] a\n  - [x] b\n\n- c\n\n    - [ ] d\n\n> - [ ] e\n")).toEqual({ done: 1, total: 4 });
  });

  it("needs text after the box, as the renderer does", () => {
    expect(counted("- [ ]\n- [x]no space\n-[ ] no marker space\n- [  ] wide\n")).toBeNull();
  });

  it("leaves out code, comments and front matter", () => {
    const text = [
      "---",
      "todo: - [ ] in front matter",
      "---",
      "```",
      "- [ ] fenced",
      "```",
      "<!-- - [ ] one line -->",
      "<!--",
      "- [ ] in a comment",
      "-->",
      "",
      "    - [ ] indented code",
      "",
      "Para",
      "    - [ ] a paragraph's lazy line",
      "",
      "- [ ] counted",
    ].join("\n");
    expect(counted(text)).toEqual({ done: 0, total: 1 });
  });
});

describe("extractHeadings tasks", () => {
  it("counts each section's tasks, its subsections' included", () => {
    const text = "# Plan\n\n## One\n\n- [x] a\n\n### Sub\n\n- [ ] b\n\n## Two\n\nNo tasks.\n";
    expect(extractHeadings(text)).toEqual([
      { level: 1, text: "Plan", tasks: { done: 1, total: 2 } },
      { level: 2, text: "One", tasks: { done: 1, total: 2 } },
      { level: 3, text: "Sub", tasks: { done: 0, total: 1 } },
      { level: 2, text: "Two" },
    ]);
  });
});
