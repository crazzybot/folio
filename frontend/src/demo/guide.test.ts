import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentMeta } from "../types";
import type { StageDocument } from "./documents";
import { GUIDE_KEYS, keysToReset } from "./links";
import type { MarksStorage } from "./marks";
import { createDemoSource, type DemoBundle } from "./source";

const meta = (id: string, location: string, title: string): DocumentMeta => ({
  id,
  filename: location.split("/").pop() ?? "",
  location,
  title,
  created: "2026-11-01T00:00:00Z",
  headings: [],
});
const spec = (title: string, content: string): StageDocument => ({ meta: meta("spec", "docs/split.md", title), content });

const guide: DemoBundle = {
  workspaceName: "split",
  documents: [meta("readme", "README.md", "Idea")],
  contents: { readme: "# Idea\n" },
  attachments: [],
  seedMarks: {},
  agentRounds: {},
  stages: [
    { spec: [spec("Draft", "# Draft\n\nUndecided.\n")] },
    { spec: [spec("First", "# First\n\nThe first pays.\n"), spec("Last", "# Last\n\nThe last pays.\n")] },
    { readme: [{ meta: meta("readme", "README.md", "Built"), content: "# Built\n" }] },
  ],
};
const relay: DemoBundle = { documents: [meta("a", "a.md", "Alpha")], contents: { a: "# Alpha\n" }, attachments: [], seedMarks: {} };

function memory(): MarksStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const open = (storage: MarksStorage | null = null) => createDemoSource("./guide/", storage, GUIDE_KEYS);
const titles = async (source: ReturnType<typeof open>) => (await source.listDocuments()).map((d) => d.title);
const note = { quote: { exact: "a", prefix: "", suffix: "" }, position: { start: 0, end: 1 }, color: "yellow" as const, note: "Hm" };

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (url) => new Response(JSON.stringify(String(url).includes("guide/") ? guide : relay), { status: 200 })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the guide's project", () => {
  it("starts with the idea alone", async () => {
    const source = open();
    expect(await titles(source)).toEqual(["Idea"]);
    await expect(source.getDocumentContent("spec")).rejects.toThrow("not found");
  });

  it("gets a stage's document, unread and in list order, and tells the app once", async () => {
    const source = open();
    await source.reads.list();
    const onChange = vi.fn();
    source.onWorkspaceChange(onChange);
    expect(await source.advance(1)).toBe(true);
    expect(onChange).toHaveBeenCalledOnce();
    expect(await titles(source)).toEqual(["Idea", "Draft"]);
    expect((await source.searchDocuments("undecided")).map((r) => r.id)).toEqual(["spec"]);
    const [readme, added] = await source.reads.list();
    expect(readme?.read?.sha1).toBe(readme?.sha1);
    expect(added?.read).toBeNull();
    // Marks go on it as on any other
    await source.marks.addHighlight("spec", note);
    expect((await source.marks.list()).documents.map((d) => d.location)).toEqual(["docs/split.md"]);
  });

  it("keeps the version read, for what a later stage changed", async () => {
    const source = open();
    await source.advance(1);
    const { sha1 } = await source.getDocumentContent("spec");
    await source.reads.mark("spec", sha1 ?? "");
    await source.advance(2, 1);
    expect(await source.reads.snapshot("spec")).toContain("Undecided.");
  });

  it("follows the option chosen, which later stages can't change", async () => {
    const source = open();
    await source.advance(1);
    await source.advance(2, 1);
    expect((await source.getDocumentContent("spec")).content).toContain("The last pays.");
    await source.advance(3, 0);
    expect(await titles(source)).toEqual(["Built", "Last"]);
  });

  it("takes the first option when none was chosen, and ends the same when stages are skipped", async () => {
    const skipped = open();
    expect(await skipped.advance(3)).toBe(true);
    const stepped = open();
    for (const stage of [1, 2, 3]) await stepped.advance(stage);
    for (const id of ["readme", "spec"]) {
      expect((await skipped.getDocumentContent(id)).content).toBe((await stepped.getDocumentContent(id)).content);
    }
    expect(await titles(skipped)).toEqual(["Built", "First"]);
  });

  it("doesn't go back, or past the last stage", async () => {
    const source = open();
    await source.advance(2);
    const onChange = vi.fn();
    source.onWorkspaceChange(onChange);
    for (const stage of [0, 1, 2, 4, 2.5]) expect(await source.advance(stage)).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
    expect(await createDemoSource("./", null).advance(1)).toBe(false);
  });

  it("is where it was left after a reload", async () => {
    const storage = memory();
    await open(storage).advance(2, 1);
    const again = open(storage);
    expect(await titles(again)).toEqual(["Idea", "Last"]);
    await again.advance(3);
    expect(await titles(again)).toEqual(["Built", "Last"]);
  });

  it("starts over when what was kept is damaged", async () => {
    const storage = memory();
    await open(storage).advance(1);
    const [key = ""] = [...storage.data.keys()].filter((k) => k.endsWith("stage"));
    for (const damaged of ["{", '{"version":1,"applied":3,"choice":null}']) {
      storage.data.set(key, damaged);
      expect(await titles(open(storage))).toEqual(["Idea"]);
    }
  });

  it("is kept and reset apart from the sample repository", async () => {
    const storage = memory();
    const sample = createDemoSource("./", storage);
    const project = open(storage);
    await sample.marks.addHighlight("a", note);
    await project.advance(1);
    await project.marks.addHighlight("spec", note);

    await project.reset();
    expect(await titles(project)).toEqual(["Idea"]);
    expect((await open(storage).marks.list()).documents).toEqual([]);
    expect((await createDemoSource("./", storage).marks.list()).documents).toHaveLength(1);

    await project.advance(1);
    await sample.reset();
    expect(await titles(open(storage))).toEqual(["Idea", "Draft"]);
    expect((await createDemoSource("./", storage).marks.list()).documents).toEqual([]);
  });
});

describe("keysToReset", () => {
  const keys = ["folio.latestRelease", "folio.theme", "folio.demo.marks", "folio.guide.demo.marks", "folio.guide.outline", "other"];

  it("takes the shown workspace's keys, and leaves the other's and the site's", () => {
    expect(keysToReset(keys, false)).toEqual(["folio.theme", "folio.demo.marks"]);
    expect(keysToReset(keys, true)).toEqual(["folio.guide.demo.marks", "folio.guide.outline"]);
  });
});
