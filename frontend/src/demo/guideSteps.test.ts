import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentMeta, Highlight } from "../types";
import { DEMO_AGENT, NO_ANSWER, REVISE_MS, TAKE_MS } from "./agent";
import type { StageDocument } from "./documents";
import { stepAt, TASK_MS, WRITE_MS, type GuideScript } from "./guide";
import { GUIDE_KEYS } from "./links";
import type { MarksStorage } from "./marks";
import { createDemoSource, type DemoBundle } from "./source";

const meta = (id: string, location: string): DocumentMeta => ({
  id,
  filename: location.split("/").pop() ?? "",
  location,
  title: id,
  created: "2026-11-01T00:00:00Z",
  headings: [],
});
const spec = (content: string): StageDocument => ({ meta: meta("spec", "docs/split.md"), content });

const rules = ["The first people pay one more each.", "The first person pays them all."];
const reviewed = (rule: string) => `# Split\n\n${rule}\n\nNo symbol.\n`;
const planned = (rule: string) => `${reviewed(rule)}\n- [ ] Page\n- [ ] Cents\n`;
const built = (rule: string) => planned(rule).replaceAll("[ ]", "[x]");
const changed = (rule: string) => `${built(rule)}- [x] Tip\n`;

const script: GuideScript = {
  docId: "spec",
  options: rules.map((rule, i) => ({ label: `Option ${i + 1}`, cents: `cents${i}`, rule })),
  decision: { passage: "The first people pay one more", note: "Who pays?" },
  suggested: { passage: "No symbol.", reply: "It works anywhere." },
  change: { passage: "No symbol.", note: "Add a tip.", word: "tip", reply: "Tipped." },
  replies: { chosen: "Chosen.", skipped: "Skipped.", words: "Pick one.", accepted: "Planned.", undecided: "Decide first.", built: "Built." },
  steps: ["Describe", "Review", "Accept", "Build", "Run", "Change", "Your project"].map((title) => ({ title, text: title, yours: title, ...(title === "Build" ? { message: "Build it." } : {}) })),
};
const bundle: DemoBundle = {
  documents: [meta("readme", "README.md")],
  contents: { readme: "# Idea\n" },
  attachments: [],
  seedMarks: {},
  agentRounds: {},
  stages: [{ spec: [spec(reviewed(rules[0] ?? ""))] }, ...[(rule: string) => `${reviewed(rule)}\nWhy.\n`, planned, built, changed].map((text) => ({ spec: rules.map((rule) => spec(text(rule))) }))],
  guide: script,
};

type Source = ReturnType<typeof createDemoSource>;
const open = (storage: MarksStorage | null = null) => createDemoSource("./guide/", storage, GUIDE_KEYS);
const text = async (source: Source) => (await source.getDocumentContent("spec")).content;
const stage = async (source: Source) => (await source.guide())?.stage;
const highlights = async (source: Source): Promise<Highlight[]> => (await source.marks.list()).documents.find((d) => d.docId === "spec")?.highlights ?? [];
const lastReplies = async (source: Source) => (await highlights(source)).map((h) => [h.state, h.replies?.at(-1)?.text]);

async function send(source: Source, highlightIds: string[], documentNote = false): Promise<void> {
  await source.marks.send([{ docId: "spec", highlightIds, documentNote, to: DEMO_AGENT.pid }], true, DEMO_AGENT.client);
  await vi.advanceTimersByTimeAsync(TAKE_MS + REVISE_MS);
}

/** The draft, and the id of the agent's decision on it. */
async function drafted(source: Source): Promise<string> {
  const run = source.runGuide();
  await vi.advanceTimersByTimeAsync(WRITE_MS);
  await run;
  return (await highlights(source))[0]?.id ?? "";
}

async function accept(source: Source): Promise<void> {
  await source.marks.setNote("spec", { text: null, requestedStatus: "accepted" });
  await send(source, [], true);
}

const documentReply = async (source: Source) => {
  const note = (await source.marks.list()).documents.find((d) => d.docId === "spec")?.note;
  return [note?.state, note?.replies?.at(-1)?.text];
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () => new Response(JSON.stringify(bundle), { status: 200 })),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the guide's steps", () => {
  it.each([0, 1])("go from the idea to the app, with option %i", async (choice) => {
    const source = open();
    expect(await source.guide()).toMatchObject({ stage: 0, docId: null, running: false });

    const id = await drafted(source);
    expect(await source.guide()).toMatchObject({ stage: 1, docId: "spec", running: false });
    expect((await highlights(source))[0]).toMatchObject({ kind: "decision", options: ["Option 1", "Option 2"], note: "Who pays?", state: "sent" });

    await source.marks.reply("spec", id, `Option ${choice + 1}`, choice);
    await send(source, [id]);
    expect(await stage(source)).toBe(2);
    expect(await text(source)).toContain(rules[choice]);
    expect(await lastReplies(source)).toEqual([["addressed", "Chosen."]]);
    // The note moves to the text of the other option; with the first, its passage stayed
    expect((await highlights(source))[0]?.passage?.exact).toBe(choice === 0 ? undefined : rules[1]);

    await accept(source);
    expect(await stage(source)).toBe(3);
    expect(await documentReply(source)).toEqual(["addressed", "Planned."]);

    const run = source.runGuide();
    const ticked: (number | undefined)[] = [];
    for (let i = 0; i < 2; i++) {
      await vi.advanceTimersByTimeAsync(TASK_MS);
      ticked.push((await source.listDocuments()).find((d) => d.id === "spec")?.meta?.tasks?.done ?? undefined);
    }
    await run;
    expect(ticked[0]).toBe(1);
    expect(await text(source)).toBe(built(rules[choice] ?? ""));
    expect((await documentReply(source))[0]).toBe("resolved");
    expect(await source.guide()).toMatchObject({ stage: 4, running: false, app: `./guide/app/index.html?cents=cents${choice}` });

    const change = source.runGuide();
    await vi.advanceTimersByTimeAsync(0);
    expect((await highlights(source)).at(-1)).toMatchObject({ note: "Add a tip.", state: "sent", quote: { exact: "No symbol." } });
    await vi.advanceTimersByTimeAsync(TAKE_MS + REVISE_MS);
    await change;
    expect((await lastReplies(source)).at(-1)).toEqual(["addressed", "Tipped."]);
    expect(await text(source)).toBe(changed(rules[choice] ?? ""));
    expect(await source.guide()).toMatchObject({ stage: 5, running: false, app: `./guide/app/index.html?cents=cents${choice}&tip` });
  });

  it("end in the same documents when they're all skipped", async () => {
    const source = open();
    for (let i = 0; i < 5; i++) await source.skipGuide();
    expect(await stage(source)).toBe(5);
    expect(await text(source)).toBe(changed(rules[0] ?? ""));
    // The decision isn't left waiting
    expect(await lastReplies(source)).toEqual([["addressed", "Skipped."]]);
    await source.skipGuide();
    await source.runGuide();
    expect(await stage(source)).toBe(5);
  });

  it("make the change for the visitor's own note on it, once the app is built", async () => {
    const source = open();
    const tip = () => source.marks.addHighlight("spec", { quote: { exact: "Split", prefix: "", suffix: "" }, position: { start: 2, end: 7 }, color: "yellow", note: "And a tip?" });
    await source.skipGuide();
    await send(source, [(await tip()).id]);
    expect((await lastReplies(source)).at(-1)).toEqual(["sent", NO_ANSWER]);
    for (let i = 0; i < 3; i++) await source.skipGuide();
    await send(source, [(await tip()).id]);
    expect((await lastReplies(source)).at(-1)).toEqual(["addressed", "Tipped."]);
    expect(await stage(source)).toBe(5);
  });

  it("answer the change's note as made when the step is skipped meanwhile", async () => {
    const source = open();
    for (let i = 0; i < 4; i++) await source.skipGuide();
    void source.runGuide();
    await vi.advanceTimersByTimeAsync(TAKE_MS);
    await source.skipGuide();
    expect(await source.guide()).toMatchObject({ stage: 5, running: false });
    await vi.advanceTimersByTimeAsync(REVISE_MS);
    expect((await lastReplies(source)).at(-1)).toEqual(["addressed", "Tipped."]);
  });

  it("show Run until the app was opened, which changes no document", () => {
    expect([0, 1, 2, 3, 4, 5].map((at) => stepAt(at, false))).toEqual([0, 1, 2, 3, 4, 6]);
    expect([0, 1, 2, 3, 4, 5].map((at) => stepAt(at, true))).toEqual([0, 1, 2, 3, 5, 6]);
  });

  it("keep an option picked and not sent when the step is skipped", async () => {
    const source = open();
    const id = await drafted(source);
    await source.marks.reply("spec", id, "Option 2", 1);
    await source.skipGuide();
    expect(await text(source)).toContain(rules[1]);
    expect(await lastReplies(source)).toEqual([["addressed", "Chosen."]]);
  });

  it("aren't blocked by notes the script doesn't expect", async () => {
    const source = open();
    const id = await drafted(source);
    const at = (exact: string) => ({ quote: { exact, prefix: "", suffix: "" }, position: { start: 0, end: exact.length }, color: "yellow" as const, note: "Hm" });
    const suggested = await source.marks.addHighlight("spec", at("symbol"));
    const other = await source.marks.addHighlight("spec", at("Split"));
    await send(source, [suggested.id, other.id]);
    expect(await lastReplies(source)).toEqual([
      ["sent", undefined],
      ["addressed", "It works anywhere."],
      ["sent", NO_ANSWER],
    ]);
    expect(await stage(source)).toBe(1);
    await source.marks.reply("spec", id, "Option 1", 0);
    await send(source, [id]);
    expect(await stage(source)).toBe(2);
  });

  it("offer the options again to an answer in words", async () => {
    const source = open();
    const id = await drafted(source);
    await source.marks.reply("spec", id, "Whoever is late");
    await send(source, [id]);
    expect(await stage(source)).toBe(1);
    expect((await highlights(source))[0]?.replies?.at(-1)).toMatchObject({ text: "Pick one.", options: ["Option 1", "Option 2"] });
    await source.marks.reply("spec", id, "Option 2", 1);
    await send(source, [id]);
    expect(await text(source)).toContain(rules[1]);
  });

  it("don't accept a spec with its decision open, but take both at once", async () => {
    const source = open();
    const id = await drafted(source);
    await accept(source);
    expect([await stage(source), await documentReply(source)]).toEqual([1, ["sent", "Decide first."]]);
    await source.marks.reply("spec", id, "Option 2", 1);
    await source.marks.setNote("spec", { text: "Good", requestedStatus: "accepted" });
    await send(source, [id], true);
    expect([await stage(source), await documentReply(source)]).toEqual([3, ["addressed", "Planned."]]);
  });

  it("run once, and stop when skipped or reset", async () => {
    const source = open();
    void source.runGuide();
    void source.runGuide();
    await vi.advanceTimersByTimeAsync(0);
    expect((await source.guide())?.running).toBe(true);
    await source.skipGuide();
    await vi.advanceTimersByTimeAsync(WRITE_MS);
    expect(await highlights(source)).toHaveLength(1);
    await source.skipGuide();
    await source.skipGuide();
    void source.runGuide();
    await vi.advanceTimersByTimeAsync(TASK_MS);
    expect(await text(source)).toContain("[x] Page");
    await source.reset();
    await vi.advanceTimersByTimeAsync(TASK_MS * 3);
    expect(await source.guide()).toMatchObject({ stage: 0, running: false });
  });

  it("answer a build asked for in Messages there, and end as the command does", async () => {
    const source = open();
    const message = async () => (await source.guide())?.message;
    for (let i = 0; i < 3; i++) await source.skipGuide();
    const run = source.runGuide(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(await message()).toMatchObject({ text: "Build it.", progress: "Reading the plan", answer: null });
    await vi.advanceTimersByTimeAsync(TASK_MS);
    expect(await message()).toMatchObject({ progress: "Working on task 2 of 2", answer: null });
    await vi.advanceTimersByTimeAsync(TASK_MS);
    await run;
    expect(await message()).toMatchObject({ answer: { text: "Built." } });
    expect(await text(source)).toBe(built(rules[0] ?? ""));
    await source.reset();
    expect(await message()).toBeNull();
  });

  it("leave Messages empty when the build is run as a command, or skipped halfway", async () => {
    const source = open();
    for (let i = 0; i < 3; i++) await source.skipGuide();
    void source.runGuide(true);
    await vi.advanceTimersByTimeAsync(TASK_MS);
    await source.skipGuide();
    expect(await source.guide()).toMatchObject({ stage: 4, running: false, message: null });
    const other = open();
    for (let i = 0; i < 3; i++) await other.skipGuide();
    void other.runGuide();
    await vi.advanceTimersByTimeAsync(TASK_MS);
    expect(await other.guide()).toMatchObject({ running: true, message: null });
  });

  it("start a build over after a reload, with the version read still there", async () => {
    const data = new Map<string, string>();
    const storage: MarksStorage = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
      removeItem: (key) => void data.delete(key),
    };
    const source = open(storage);
    for (let i = 0; i < 3; i++) await source.skipGuide();
    void source.runGuide();
    await vi.advanceTimersByTimeAsync(TASK_MS);
    const { sha1, content } = await source.getDocumentContent("spec");
    await source.reads.mark("spec", sha1 ?? "");
    const again = open(storage);
    expect(await again.guide()).toMatchObject({ stage: 3, running: false });
    expect(await text(again)).toBe(planned(rules[0] ?? ""));
    expect(await again.reads.snapshot("spec")).toBe(content);
  });
});
