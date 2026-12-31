import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findDocument, scanWorkspace } from "../../packages/core/src/scanner";
import { findPassage } from "../../packages/core/src/sourceMap";
import { guideScript, guideStages } from "../scripts/guide.mjs";

let dir: string;

function write(file: string, text: string): void {
  const to = path.join(dir, file);
  mkdirSync(path.dirname(to), { recursive: true });
  writeFileSync(to, text);
}

const steps = (value: object) => write("steps.json", JSON.stringify(value));

async function scan(workspace: string) {
  const docs = [];
  for (const meta of await scanWorkspace(workspace)) {
    const found = await findDocument(workspace, meta.id);
    if (found !== null) docs.push({ meta, content: found.content });
  }
  return docs;
}

const options = [{ rule: "The first pays." }, { rule: "The last pays." }];

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "folio-guide-test-"));
  write("workspace/README.md", "# Idea\n");
  write("stages/1-draft/docs/split.md", "---\nstatus: draft\n---\n# Split\n\nUndecided.\n");
  write("stages/2-reviewed/docs/split.md", "---\nstatus: accepted\n---\n# Split\n\n{{rule}}\n\n- [ ] Build it\n");
  steps({ options, stages: ["1-draft", "2-reviewed"] });
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the demo guide's stages", () => {
  it("scans each over the ones before, with a version per option where the text depends on it", async () => {
    const [draft, reviewed, ...rest] = await guideStages(dir, scan);
    expect(rest).toEqual([]);
    const [[id, drafts] = ["", []]] = Object.entries(draft ?? {});
    expect(drafts.map((d) => [d.meta.location, d.meta.title, d.meta.meta?.status])).toEqual([["docs/split.md", "Split", "draft"]]);
    const versions = reviewed?.[id] ?? [];
    expect(versions.map((d) => /The \w+ pays\./.exec(d.content)?.[0])).toEqual(["The first pays.", "The last pays."]);
    expect(versions[0]?.meta.meta).toMatchObject({ status: "accepted", tasks: { done: 0, total: 1 } });
  });

  it("refuses a stage that changes nothing", async () => {
    write("stages/1-draft/README.md", "# Idea\n");
    await expect(guideStages(dir, scan)).rejects.toThrow("stage 1-draft doesn't change README.md");
  });

  it("refuses a file that isn't a document", async () => {
    write("stages/1-draft/app.html", "<p>");
    await expect(guideStages(dir, scan)).rejects.toThrow("1-draft/app.html isn't a document");
  });

  it("refuses options that don't fit the text", async () => {
    steps({ options: [options[0], {}], stages: ["1-draft", "2-reviewed"] });
    await expect(guideStages(dir, scan)).rejects.toThrow("option 2 has no text for {{rule}}");
    steps({ options: [options[0], options[0]], stages: ["1-draft", "2-reviewed"] });
    await expect(guideStages(dir, scan)).rejects.toThrow("two options have the same text");
    steps({ options: options.map((o) => ({ ...o, more: "x" })), stages: ["1-draft", "2-reviewed"] });
    await expect(guideStages(dir, scan)).rejects.toThrow("no stage has {{more}}");
  });

  it("refuses stages that steps.json and the folder don't agree on", async () => {
    steps({ options, stages: ["1-draft"] });
    await expect(guideStages(dir, scan)).rejects.toThrow("stages/2-reviewed isn't in steps.json");
    steps({ options, stages: ["1-draft", "2-reviewed", "3-built"] });
    await expect(guideStages(dir, scan)).rejects.toThrow("stages/3-built doesn't exist");
  });
});

describe("the demo guide's script", () => {
  const script = {
    options: options.map((o, i) => ({ ...o, label: `Option ${i}`, cents: `c${i}` })),
    stages: ["1-draft", "2-reviewed"],
    decision: { document: "docs/split.md", passage: "Undecided.", note: "Who?" },
    suggested: { document: "docs/split.md", passage: "Undecided", reply: "Yes." },
    replies: { chosen: "a", skipped: "b", words: "c", accepted: "d", undecided: "e", built: "f" },
    steps: [{ title: "Describe", text: "Do it", command: "/folio:draft", yours: "Same" }],
    change: { document: "docs/split.md", passage: "Undecided.", note: "Add a tip.", word: "tip", reply: "Added." },
  };
  const bundled = async (change: object) => {
    steps({ ...script, ...change });
    return guideScript(dir, await guideStages(dir, scan), findPassage);
  };

  it("names the spec by its id, and the options", async () => {
    const [id] = Object.keys((await guideStages(dir, scan))[0] ?? {});
    expect(await bundled({})).toMatchObject({ docId: id, options: [{ label: "Option 0", cents: "c0" }, { label: "Option 1", cents: "c1" }] });
  });

  it("refuses one that doesn't fit the documents", async () => {
    await expect(bundled({ decision: { ...script.decision, passage: "Decided." } })).rejects.toThrow(`"Decided." isn't on a line`);
    await expect(bundled({ suggested: { ...script.suggested, document: "README.md" } })).rejects.toThrow("isn't in its stage");
    await expect(bundled({ replies: { ...script.replies, words: "" } })).rejects.toThrow('the reply "words"');
    await expect(bundled({ change: { ...script.change, note: "Add more." } })).rejects.toThrow(`doesn't say "tip"`);
    await expect(bundled({ steps: [{ title: "Describe" }] })).rejects.toThrow("a step needs");
    await expect(bundled({ options })).rejects.toThrow("option 1 needs a label");
  });
});
