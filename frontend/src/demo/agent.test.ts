import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentMarks } from "../types";
import { DEMO_AGENT, NO_ANSWER, REVISE_MS, TAKE_MS, workingText } from "./agent";
import { createDemoSource, type DemoBundle } from "./source";

const meta = (id: string) => ({ id, filename: `${id}.md`, location: `docs/${id}.md`, title: id, created: "2026-11-01T00:00:00Z", headings: [] });
const reply = { passage: "Limits are per endpoint,\nnot per tenant.", replacement: "Limits are per tenant.", text: "Per tenant now." };
const bundle: DemoBundle = {
  workspaceName: "relay",
  documents: [meta("limits"), meta("other")],
  contents: {
    limits: "# Limits\n\nLimits are per endpoint,\nnot per tenant.\n\nNever dropped.\n",
    other: "# Other\n\nNever dropped.\n",
  },
  attachments: [],
  seedMarks: {},
  agentRounds: { limits: { revision: "# Limits\n\nLimits are per tenant.\n\nNever dropped.\n", replies: [reply] } },
};

function memory() {
  const saved = new Map<string, string>();
  return {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  };
}

const served = vi.fn<() => DemoBundle>();
beforeEach(() => {
  vi.useFakeTimers();
  served.mockReturnValue(bundle);
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(served()), { status: 200 }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Source = ReturnType<typeof createDemoSource>;

const note = (source: Source, docId: string, exact: string) =>
  source.marks.addHighlight(docId, { quote: { exact, prefix: "", suffix: "" }, position: { start: 0, end: exact.length }, color: "yellow", note: "Hm" });
const send = (source: Source, docId: string, highlightIds: string[], documentNote = false) =>
  source.marks.send([{ docId, highlightIds, documentNote, to: DEMO_AGENT.pid }], true, DEMO_AGENT.client);
const marksOf = async (source: Source, docId: string): Promise<DocumentMarks> => {
  const found = (await source.marks.list()).documents.find((d) => d.docId === docId);
  if (found === undefined) throw new Error(`No marks on ${docId}`);
  return found;
};
const answers = async (source: Source, docId: string) =>
  (await marksOf(source, docId)).highlights.map((h) => [h.state, h.replies?.map((r) => r.text), h.passage?.exact]);

describe("the simulated agent", () => {
  it("takes the notes, then revises the document and answers those on what it rewrote", async () => {
    const source = createDemoSource("./", null);
    const on = await note(source, "limits", "not per tenant");
    const off = await note(source, "limits", "Never dropped");
    const onChange = vi.fn();
    source.onWorkspaceChange(onChange);
    await send(source, "limits", [on.id, off.id]);
    const round = async () => (await marksOf(source, "limits")).rounds?.[0];
    expect(await round()).toMatchObject({ via: "send", client: "Claude Code (demo)", to: 0 });
    expect((await round())?.picked).toBeUndefined();

    await vi.advanceTimersByTimeAsync(TAKE_MS);
    expect((await round())?.picked).toBeDefined();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((await source.getDocumentContent("limits")).content).toBe(bundle.contents["limits"]);

    await vi.advanceTimersByTimeAsync(REVISE_MS);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect((await source.getDocumentContent("limits")).content).toBe(bundle.agentRounds?.["limits"]?.revision);
    expect(await answers(source, "limits")).toEqual([
      ["addressed", [reply.text], reply.replacement],
      ["sent", [NO_ANSWER], undefined],
    ]);
    expect((await marksOf(source, "limits")).highlights[0]?.replies?.[0]?.author).toEqual({ kind: "agent", name: "Claude Code (demo)" });
  });

  it("keeps the quote of a note on words that stayed", async () => {
    const source = createDemoSource("./", null);
    const { id } = await note(source, "limits", "Limits are per");
    await send(source, "limits", [id]);
    await vi.advanceTimersByTimeAsync(TAKE_MS + REVISE_MS);
    expect(await answers(source, "limits")).toEqual([["addressed", [reply.text], undefined]]);
  });

  it("tells apart passages on one line, and the same words elsewhere", async () => {
    const revision = "Limits are per tenant. Never dropped.\n\nNot per week.\n";
    served.mockReturnValue({
      ...bundle,
      contents: { ...bundle.contents, limits: "Limits are per endpoint. Never dropped.\n\nNot per week.\n" },
      agentRounds: { limits: { revision, replies: [{ passage: "Limits are per endpoint.", replacement: "Limits are per tenant.", text: "Changed." }] } },
    });
    const source = createDemoSource("./", null);
    const sameLine = await note(source, "limits", "Never dropped");
    const elsewhere = await source.marks.addHighlight("limits", {
      quote: { exact: "per", prefix: "Not ", suffix: " week." },
      position: { start: 45, end: 48 },
      color: "yellow",
      note: "Hm",
    });
    await send(source, "limits", [sameLine.id, elsewhere.id]);
    await vi.advanceTimersByTimeAsync(TAKE_MS + REVISE_MS);
    expect((await answers(source, "limits")).map(([, texts]) => texts)).toEqual([[NO_ANSWER], [NO_ANSWER]]);
    const on = await note(source, "limits", "per endpoint");
    await send(source, "limits", [on.id]);
    await vi.advanceTimersByTimeAsync(TAKE_MS + REVISE_MS);
    expect((await answers(source, "limits"))[2]?.[1]).toEqual(["Changed."]);
  });

  it("is said to be working from when it takes the notes until it answers", async () => {
    const source = createDemoSource("./", null);
    const agent = await source.agent();
    const text = async () =>
      workingText(new Map((await source.marks.list()).documents.map((d) => [d.docId, d])), await source.listDocuments(), agent === null ? [] : [agent]);
    const { id } = await note(source, "limits", "not per tenant");
    await source.marks.setNote("other", { text: "Fine.", requestedStatus: null });
    await send(source, "limits", [id]);
    expect(await text()).toBeNull();
    await vi.advanceTimersByTimeAsync(TAKE_MS);
    expect(await text()).toBe("Claude Code (demo) is working on limits.md…");
    await send(source, "other", [], true);
    await vi.advanceTimersByTimeAsync(TAKE_MS);
    expect(await text()).toBe("Claude Code (demo) is working on 2 documents…");
    await vi.advanceTimersByTimeAsync(REVISE_MS);
    expect(await text()).toBeNull();
  });

  it("says it has no answer elsewhere, and leaves the document alone", async () => {
    const source = createDemoSource("./", null);
    const off = await note(source, "limits", "Never dropped");
    const other = await note(source, "other", "Never dropped");
    await source.marks.setNote("other", { text: "Fine.", requestedStatus: null });
    await send(source, "limits", [off.id]);
    await send(source, "other", [other.id], true);
    await vi.advanceTimersByTimeAsync(TAKE_MS + REVISE_MS);
    expect((await source.getDocumentContent("limits")).content).toBe(bundle.contents["limits"]);
    expect(await answers(source, "limits")).toEqual([["sent", [NO_ANSWER], undefined]]);
    expect(await answers(source, "other")).toEqual([["sent", [NO_ANSWER], undefined]]);
    expect((await marksOf(source, "other")).note?.replies?.map((r) => r.text)).toEqual([NO_ANSWER]);
  });

  it("has one prepared round: a later note there gets no made-up answer", async () => {
    const source = createDemoSource("./", null);
    const { id } = await note(source, "limits", "not per tenant");
    await send(source, "limits", [id]);
    await vi.advanceTimersByTimeAsync(TAKE_MS + REVISE_MS);
    await source.marks.reply("limits", id, "And bursts?");
    await send(source, "limits", [id]);
    await vi.advanceTimersByTimeAsync(TAKE_MS + REVISE_MS);
    expect((await answers(source, "limits"))[0]?.slice(0, 2)).toEqual(["sent", [reply.text, "And bursts?", NO_ANSWER]]);
  });

  it("answers after a reload what was sent before it, once", async () => {
    const storage = memory();
    const before = createDemoSource("./", storage);
    const { id } = await note(before, "limits", "not per tenant");
    await send(before, "limits", [id]);
    vi.clearAllTimers(); // The page is gone, and its timers
    const after = createDemoSource("./", storage);
    await after.listDocuments();
    await vi.advanceTimersByTimeAsync(TAKE_MS + REVISE_MS);
    expect(await answers(after, "limits")).toEqual([["addressed", [reply.text], reply.replacement]]);
    const again = createDemoSource("./", storage);
    await again.listDocuments();
    await vi.advanceTimersByTimeAsync(TAKE_MS + REVISE_MS);
    expect((await marksOf(again, "limits")).highlights[0]?.replies).toHaveLength(1);
  });

  it("leaves alone a note deleted, or a demo reset, while it works", async () => {
    const source = createDemoSource("./", null);
    const { id } = await note(source, "limits", "not per tenant");
    await send(source, "limits", [id]);
    await vi.advanceTimersByTimeAsync(TAKE_MS);
    await source.marks.deleteHighlight("limits", id);
    await vi.advanceTimersByTimeAsync(REVISE_MS);
    expect((await source.getDocumentContent("limits")).content).toBe(bundle.contents["limits"]);

    const second = await note(source, "limits", "not per tenant");
    await send(source, "limits", [second.id]);
    await source.reset();
    await vi.advanceTimersByTimeAsync(TAKE_MS + REVISE_MS);
    expect((await source.marks.list()).documents).toEqual([]);
  });

  it("doesn't answer copied notes", async () => {
    const source = createDemoSource("./", null);
    const { id } = await note(source, "limits", "not per tenant");
    await source.marks.send([{ docId: "limits", highlightIds: [id], documentNote: false }], true);
    await vi.advanceTimersByTimeAsync(TAKE_MS + REVISE_MS);
    expect(await answers(source, "limits")).toEqual([["sent", undefined, undefined]]);
  });

  it("is there only in a demo with rounds for it", async () => {
    expect(await createDemoSource("./", null).agent()).toEqual({ ...DEMO_AGENT, root: "relay" });
    const { agentRounds: _none, ...plain } = bundle;
    served.mockReturnValue(plain);
    expect(await createDemoSource("./", null).agent()).toBeNull();
  });
});
