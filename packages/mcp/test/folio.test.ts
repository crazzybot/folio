import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { messagesFor, postMessage, readPresence, requestStop, requestStopSync, stopRequested } from "../../core/src/agents";
import { MarksStore, newRoundId, realPath } from "../../core/src/marks";
import type { Highlight } from "../../core/src/marks";
import { readRequests, writeRequest } from "../../core/src/requests";
import { png } from "../../core/test/fixtures";
import { agentName, Folio, FolioError } from "../src/folio";

const ADR = `# Event store

Status: proposed

## Decision

We will store events in Postgres, one table per aggregate.
`;

let root: string;
let dataDir: string;
let store: MarksStore;
let folio: Folio;
let settings: Record<string, unknown>;

const adr = () => path.join(root, "docs", "adr.md");
const file = (location: string) => path.join(realPath(root), ...location.split("/"));

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-root-"));
  dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-data-"));
  mkdirSync(path.join(root, "docs"));
  mkdirSync(path.join(root, "node_modules"));
  writeFileSync(adr(), ADR);
  writeFileSync(path.join(root, "README.md"), "---\ntags: [intro]\n---\n# Readme\n\nHello.\n");
  writeFileSync(path.join(root, "node_modules", "dep.md"), "# Not listed\n");
  store = new MarksStore(dataDir);
  settings = {};
  folio = new Folio({ root, dataDir, settings: () => settings, watch: false });
});

async function note(text: string | null, extra: Record<string, unknown> = {}): Promise<Highlight> {
  const exact = "one table per aggregate";
  const start = ADR.indexOf(exact);
  const added = await store.addHighlight(adr(), {
    color: "yellow",
    note: text,
    quote: { exact, prefix: "", suffix: "" },
    position: { start, end: start + exact.length },
  });
  return Object.keys(extra).length === 0 ? added : store.updateHighlight(adr(), added.id, extra);
}

const records = () => store.records().then((all) => all.map(([, record]) => record));

describe("listDocuments", () => {
  it("lists the documents under the root, skipping the default folders", async () => {
    await note("Why?");
    const listed = await folio.listDocuments();
    expect(listed).toEqual([
      { path: file("README.md"), title: "Readme", status: null, tags: ["intro"], openNotes: 0 },
      { path: file("docs/adr.md"), title: "Event store", status: "proposed", tags: [], openNotes: 1 },
    ]);
  });

  it("filters", async () => {
    await note("Why?");
    const paths = async (filter: Parameters<Folio["listDocuments"]>[0]) => (await folio.listDocuments(filter)).map((d) => d.path);
    expect(await paths({ withOpenNotes: true })).toEqual([file("docs/adr.md")]);
    expect(await paths({ folder: "docs" })).toEqual([file("docs/adr.md")]);
    expect(await paths({ folder: path.join(root, "docs") })).toEqual([file("docs/adr.md")]);
    expect(await paths({ status: "Proposed" })).toEqual([file("docs/adr.md")]);
    expect(await paths({ tag: "#intro" })).toEqual([file("README.md")]);
  });

  it("follows the app's scan settings", async () => {
    settings = { skipDirs: ["docs"] };
    expect((await folio.listDocuments()).map((d) => d.path)).toEqual([file("README.md"), file("node_modules/dep.md")]);
  });

  it("refuses a folder outside the root", async () => {
    await expect(folio.listDocuments({ folder: os.tmpdir() })).rejects.toBeInstanceOf(FolioError);
    await expect(folio.listDocuments({ folder: "../elsewhere" })).rejects.toBeInstanceOf(FolioError);
  });
});

describe("reviewNotes", () => {
  it("gives the notes with their ids, marks them sent and records a round", async () => {
    const h = await note("Why not a single table?");
    await note(null); // a highlight without a note: private
    const result = await folio.reviewNotes({}, "Claude Code");
    expect(result?.text).toContain(`1. ${file("docs/adr.md")}:7 · Event store › Decision · note ${h.id.slice(0, 8)}`);
    expect(result?.text).toContain("Why not a single table?");
    expect([result?.notes, result?.documents]).toEqual([1, 1]);

    const [record] = await records();
    expect(record?.highlights.find((x) => x.id === h.id)?.state).toBe("sent");
    expect(record?.rounds?.map((r) => [r.via, r.client, r.notes])).toEqual([["mcp", "Claude Code", [h.id]]]);

    // Sent: not again, unless asked
    expect(await folio.reviewNotes({}, "Claude Code")).toBeNull();
    expect((await folio.reviewNotes({ includeSent: true }, "Claude Code"))?.notes).toBe(1);
  });

  it("leaves out addressed, resolved and private notes", async () => {
    await note("Done?", { state: "addressed" });
    await note("Closed", { state: "resolved" });
    await note("Mine", { private: true });
    expect(await folio.reviewNotes({}, "Codex")).toBeNull();
    expect((await folio.reviewNotes({ includeAddressed: true }, "Codex"))?.notes).toBe(1);
  });

  it("sends a status change with the document's note", async () => {
    await store.setNote(adr(), { text: null, requestedStatus: "accepted" });
    const result = await folio.reviewNotes({ paths: ["docs/adr.md"] }, "Claude Code");
    expect(result?.text).toContain('Status: I\'ve decided on "accepted": change it to that word. It is "proposed" now, on line 3');
    const [record] = await records();
    expect(record?.documentNote?.state).toBe("sent");
  });

  it("asks for the framework's next step when a spec-kit feature's spec is approved", async () => {
    const feature = path.join(root, "specs", "001-albums");
    mkdirSync(path.join(root, ".specify"));
    mkdirSync(feature, { recursive: true });
    writeFileSync(path.join(feature, "spec.md"), "# Albums\n\n**Status**: Draft\n");
    writeFileSync(path.join(feature, "plan.md"), "# Plan\n");
    writeFileSync(path.join(feature, "tasks.md"), "# Tasks\n\n- [ ] T001 Start\n");
    await store.setNote(path.join(feature, "spec.md"), { text: null, requestedStatus: null, approval: { step: "implement", state: "waiting" } });
    const result = await folio.reviewNotes({ paths: ["specs/001-albums/spec.md"] }, "Claude Code");
    expect(result?.text).toContain(
      "Approve: I've approved the spec-kit feature specs/001-albums (waiting for review). " +
        "Go ahead with its next step: implement its tasks (step `implement`).",
    );
    expect(result?.text).not.toContain("Status: I've decided");
  });

  it("leaves an approval out once its feature has moved on", async () => {
    const feature = path.join(root, "specs", "001-albums");
    mkdirSync(path.join(root, ".specify"));
    mkdirSync(feature, { recursive: true });
    writeFileSync(path.join(feature, "spec.md"), "# Albums\n");
    writeFileSync(path.join(feature, "tasks.md"), "# Tasks\n\n- [x] T001 Start\n- [ ] T002 Next\n");
    await store.setNote(path.join(feature, "spec.md"), { text: null, requestedStatus: null, approval: { step: "implement", state: "waiting" } });
    expect(await folio.reviewNotes({ paths: ["specs/001-albums/spec.md"] }, "Claude Code")).toBeNull();
  });

  it("uses the app's opening line", async () => {
    await note("Why?");
    settings = { reviewIntro: "Notes on {documents}:" };
    expect((await folio.reviewNotes({}, "Claude Code"))?.text.split("\n")[0]).toBe("Notes on adr.md:");
  });

  it("starts without an opening line when it's turned off", async () => {
    await note("Why?");
    settings = { reviewIntroOn: false, reviewIntro: "Notes on {documents}:" };
    expect((await folio.reviewNotes({}, "Claude Code"))?.text.startsWith("1. ")).toBe(true);
  });

  it("refuses paths it doesn't list", async () => {
    await expect(folio.reviewNotes({ paths: ["docs/missing.md"] }, "Claude Code")).rejects.toThrow("missing.md");
    await expect(folio.reviewNotes({ paths: ["/etc/hosts"] }, "Claude Code")).rejects.toBeInstanceOf(FolioError);
  });
});

describe("waitForReview", () => {
  /** What Send in the Send dialog records, with an agent in a review loop; or (via copy) Copy. */
  const send = (file: string, highlightIds: string[], via: "send" | "copy" = "send") =>
    store.send(file, {
      roundId: newRoundId(),
      highlightIds,
      documentNote: false,
      markSent: true,
      via,
      ...(via === "send" ? { client: "Claude Code" } : {}),
    });
  /** A wait that isn't stopped: its notes, or null at the timeout. */
  const wait = async (request: Parameters<Folio["waitForReview"]>[0]) => {
    const result = await folio.waitForReview(request, "Claude Code");
    if (typeof result === "string") throw new Error("Stopped");
    return result;
  };
  const presence = () => JSON.parse(readFileSync(path.join(dataDir, "agents", `${process.pid}.json`), "utf8")) as Record<string, unknown>;

  it("waits for notes the user sends, and tells the app it's waiting", async () => {
    const h = await note("Why not a single table?");
    const since = new Date().toISOString();
    const waiting = wait({ since, timeoutMs: 5_000 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(presence()).toMatchObject({ root: realPath(root), client: "Claude Code", state: "waiting", since });
    expect(presence()).not.toHaveProperty("panelSession");

    await send(adr(), [h.id]);
    const sent = await waiting;
    expect(sent?.text).toContain(`note ${h.id.slice(0, 8)}`);
    expect([sent?.notes, sent?.documents]).toEqual([1, 1]);
    expect(Date.parse(sent?.since ?? "")).toBeGreaterThanOrEqual(Date.parse(since) - 1000);
    expect(presence()).toMatchObject({ state: "working", since: sent?.since });
    // No round of its own: the app recorded it, and it's now picked up
    expect((await records())[0]?.rounds).toHaveLength(1);
    expect((await records())[0]?.rounds?.[0]?.picked).toBeDefined();

    folio.leave();
    expect(() => presence()).toThrow();
  });

  it("gives the user's reply on a document note whose status change is done", async () => {
    writeFileSync(adr(), ADR.replace("Status: proposed", "Status: accepted"));
    await store.setNote(adr(), { text: null, requestedStatus: "accepted" });
    await store.reply(adr(), null, { author: { kind: "agent", name: "Claude Code" }, text: "Changed the status line." });
    await store.reply(adr(), null, { author: { kind: "user" }, text: "Implement it" });
    const since = new Date().toISOString();
    const waiting = wait({ since, timeoutMs: 5_000 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    await store.send(adr(), { roundId: newRoundId(), highlightIds: [], documentNote: true, markSent: true, via: "send", client: "Claude Code" });
    const sent = await waiting;
    expect(sent?.text).toContain("Implement it");
    expect(sent?.text).not.toContain("I've decided on");
    expect([sent?.notes, sent?.documents]).toEqual([1, 1]);
  });

  it("takes a message sent alone, once", async () => {
    const since = new Date().toISOString();
    const waiting = wait({ since, timeoutMs: 5_000 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    await postMessage(dataDir, process.pid, "All answered: go on to phase 2.");
    const sent = await waiting;
    expect(sent).toMatchObject({ text: "Message from the user: All answered: go on to phase 2.", notes: 0, documents: 0, since });
    expect(sent?.message).toBe("All answered: go on to phase 2.");
    expect(await messagesFor(dataDir, process.pid)).toEqual([]);
    expect(await wait({ since, timeoutMs: 300 })).toBeNull();
  });

  it("gives a message sent with notes first, and only this session's", async () => {
    const h = await note("Why not a single table?");
    const since = new Date().toISOString();
    await postMessage(dataDir, process.pid + 1, "For another session.");
    await postMessage(dataDir, process.pid, "These are the last ones.");
    await send(adr(), [h.id]);
    const sent = await wait({ since, timeoutMs: 5_000 });
    expect(sent?.text.startsWith("Message from the user: These are the last ones.\n\nReview notes on adr.md.")).toBe(true);
    expect(sent?.notes).toBe(1);
    expect((await messagesFor(dataDir, process.pid + 1)).map((m) => m.text)).toEqual(["For another session."]);
  });

  it("drops the messages nobody took when the session leaves", async () => {
    await postMessage(dataDir, process.pid, "Too late.");
    folio.leave();
    expect(await messagesFor(dataDir, process.pid)).toEqual([]);
  });

  it("gives every document of one send, which shares a round id across them", async () => {
    const h = await note("Why not a single table?");
    const readme = path.join(root, "README.md");
    const r = await store.addHighlight(readme, {
      color: "yellow",
      note: "Say more",
      quote: { exact: "Hello", prefix: "", suffix: "" },
      position: { start: 0, end: 5 },
    });
    const since = new Date().toISOString();
    const waiting = wait({ since, timeoutMs: 5_000 });
    // As the app's Send does: one round id for all the documents
    const roundId = newRoundId();
    for (const [doc, id] of [[adr(), h.id], [readme, r.id]] as const) {
      await store.send(doc, { roundId, highlightIds: [id], documentNote: false, markSent: true, via: "send", client: "Claude Code" });
    }
    const sent = await waiting;
    expect([sent?.notes, sent?.documents]).toEqual([2, 2]);
    expect(sent?.text).toContain(`note ${h.id.slice(0, 8)}`);
    expect(sent?.text).toContain(`note ${r.id.slice(0, 8)}`);
  });

  it("only takes notes sent after since, by the user, on documents under the root", async () => {
    const h = await note("Why?");
    await send(adr(), [h.id]);
    const later = new Date(Date.now() + 2_000).toISOString();
    expect(await folio.waitForReview({ since: later, timeoutMs: 300 }, "Claude Code")).toBeNull();

    // An agent's own fetch is a round too, but not one the user sent
    const now = (await records())[0]?.rounds?.[0]?.at ?? "";
    expect(await folio.reviewNotes({ includeSent: true }, "Claude Code")).not.toBeNull();
    const delivered = await wait({ since: now, timeoutMs: 300 });
    expect(delivered?.notes).toBe(1); // the send, in the same second as since
    expect(await folio.waitForReview({ since: now, timeoutMs: 300 }, "Claude Code")).toBeNull(); // given once

    // A document in another repo, sent while this session waits
    const other = mkdtempSync(path.join(os.tmpdir(), "folio-mcp-other-"));
    writeFileSync(path.join(other, "spec.md"), "# Spec\n\nElsewhere.\n");
    const elsewhere = await store.addHighlight(path.join(other, "spec.md"), {
      color: "yellow",
      note: "Not for this session",
      quote: { exact: "Elsewhere", prefix: "", suffix: "" },
      position: { start: 8, end: 17 },
    });
    const waiting = folio.waitForReview({ since: new Date().toISOString(), timeoutMs: 1_000 }, "Claude Code");
    await send(path.join(other, "spec.md"), [elsewhere.id]);
    expect(await waiting).toBeNull();
  });

  it("leaves out notes copied to paste elsewhere", async () => {
    const h = await note("For a colleague");
    const waiting = wait({ since: new Date().toISOString(), timeoutMs: 1_000 });
    await send(adr(), [h.id], "copy");
    expect(await waiting).toBeNull();
  });

  it("ends the loop when the user asks in the app, waiting or not", async () => {
    const waiting = folio.waitForReview({ timeoutMs: 5_000 }, "Claude Code");
    await new Promise((resolve) => setTimeout(resolve, 100));
    await requestStop(dataDir, process.pid);
    expect(await waiting).toBe("ended");
    expect(() => presence()).toThrow();

    // Asked while the agent worked on notes: the next wait ends at once
    await requestStop(dataDir, process.pid);
    expect(await folio.waitForReview({ timeoutMs: 5_000 }, "Claude Code")).toBe("ended");
    expect(await stopRequested(dataDir, process.pid)).toBeNull();
  });

  it("ends the loop when the app quits, and says so", async () => {
    const waiting = folio.waitForReview({ timeoutMs: 5_000 }, "Claude Code");
    await new Promise((resolve) => setTimeout(resolve, 100));
    requestStopSync(dataDir, process.pid, "quit");
    expect(await waiting).toBe("quit");
    expect(() => presence()).toThrow();
    expect(await stopRequested(dataDir, process.pid)).toBeNull();
  });

  it("names the agent panel session it runs in, so the panel knows its loop", async () => {
    process.env["FOLIO_AGENT_SESSION"] = "s1";
    try {
      const abort = new AbortController();
      const waiting = folio.waitForReview({ timeoutMs: 5_000, signal: abort.signal }, "Claude Code");
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(presence()).toMatchObject({ state: "waiting", panelSession: "s1" });
      abort.abort();
      await waiting;
    } finally {
      delete process.env["FOLIO_AGENT_SESSION"];
    }
  });

  it("says where the agent runs, and keeps when its loop started as it waits again", async () => {
    const saved = { entrypoint: process.env["CLAUDE_CODE_ENTRYPOINT"], terminal: process.env["TERM_PROGRAM"] };
    process.env["CLAUDE_CODE_ENTRYPOINT"] = "cli";
    process.env["TERM_PROGRAM"] = "iTerm.app";
    try {
      expect(await wait({ timeoutMs: 50 })).toBeNull();
      const started = presence()["started"];
      expect(presence()).toMatchObject({ entrypoint: "cli", terminal: "iTerm.app" });
      expect(typeof started).toBe("string");
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(await wait({ timeoutMs: 50 })).toBeNull();
      expect(presence()["started"]).toBe(started);
    } finally {
      for (const [key, value] of [["CLAUDE_CODE_ENTRYPOINT", saved.entrypoint], ["TERM_PROGRAM", saved.terminal]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it("stops when the call is cancelled, and refuses a since that isn't a time", async () => {
    const abort = new AbortController();
    const waiting = folio.waitForReview({ timeoutMs: 60_000, signal: abort.signal }, "Claude Code");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(presence()).toMatchObject({ state: "waiting" });
    abort.abort();
    expect(await waiting).toBeNull();
    // Interrupted (Esc): no longer waiting in the app, not until the deadline
    expect(() => presence()).toThrow();
    await expect(folio.waitForReview({ since: "yesterday", timeoutMs: 1_000 }, "Claude Code")).rejects.toBeInstanceOf(FolioError);
  });
});

describe("reply", () => {
  it("answers a note by its short id and marks it addressed", async () => {
    const h = await note("Why?");
    await folio.reviewNotes({}, "Claude Code");
    const said = await folio.reply({ noteId: h.id.slice(0, 8), text: "Switched to one table.", addressed: true }, "Claude Code");
    expect(said).toContain("addressed");
    const saved = (await records())[0]?.highlights.find((x) => x.id === h.id);
    expect(saved?.state).toBe("addressed");
    expect(saved?.replies?.map((r) => [r.author, r.text])).toEqual([
      [{ kind: "agent", name: "Claude Code" }, "Switched to one table."],
    ]);
    // The document itself is never written
    expect(readFileSync(adr(), "utf8")).toBe(ADR);
  });

  it("keeps a note it asked about sent: answered, it waits on the user", async () => {
    const h = await note("Why?");
    await folio.reviewNotes({}, "Claude Code");
    expect(await folio.reply({ noteId: h.id, text: "Which table?" }, "Claude Code")).toContain("isn't sent to you again");
    expect((await records())[0]?.highlights.find((x) => x.id === h.id)?.state).toBe("sent");
    // Not sent again, nor counted as waiting on the agent
    expect(await folio.reviewNotes({}, "Claude Code")).toBeNull();
    expect((await folio.listDocuments({})).find((d) => d.path === file("docs/adr.md"))?.openNotes).toBe(0);
  });

  it("keeps the passage that replaced the quote, when it's in the file", async () => {
    const h = await note("Why?");
    const said = await folio.reply({ noteId: h.id, text: "Reworded.", addressed: true, passage: "store events in **Postgres**," }, "Claude Code");
    expect(said).toContain("Folio highlights the new passage");
    expect((await records())[0]?.highlights.find((x) => x.id === h.id)?.passage?.exact).toBe("store events in **Postgres**,");

    // Not in the file: refused, and nothing saved
    const other = await note("And this?");
    await expect(folio.reply({ noteId: other.id, text: "Done.", passage: "Words nobody wrote" }, "Claude Code")).rejects.toThrow(
      /isn't in .*Nothing was saved/,
    );
    expect((await records())[0]?.highlights.find((x) => x.id === other.id)?.replies).toBeUndefined();
  });

  it("asks the user to pick from options, and gets their pick back", async () => {
    const h = await note("Add more examples?");
    await folio.reviewNotes({}, "Claude Code");
    const said = await folio.reply({ noteId: h.id, text: "Which ones?", options: ["TypeScript", "Shell"] }, "Claude Code");
    expect(said).toContain("picks one of your options");
    await store.reply(adr(), h.id, { author: { kind: "user" }, text: "Shell", choice: 1 });
    const sent = await folio.reviewNotes({}, "Claude Code");
    expect(sent?.text).toContain("   1. TypeScript\n   2. Shell\n\n   My choice: 2. Shell");
    await expect(folio.reply({ noteId: h.id, text: "Done.", addressed: true, options: ["A", "B"] }, "X")).rejects.toThrow(/leave addressed out/);
  });

  it("marks a reply that asks a question in words", async () => {
    const h = await note("Shorten this?");
    await folio.reviewNotes({}, "Claude Code");
    const said = await folio.reply({ noteId: h.id, text: "Down to how many lines?", kind: "question" }, "Claude Code");
    expect(said).toContain("waits for the user to answer");
    expect((await records())[0]?.highlights.find((x) => x.id === h.id)?.replies?.[0]?.kind).toBe("question");
    await expect(folio.reply({ noteId: h.id, text: "Done.", addressed: true, kind: "question" }, "X")).rejects.toThrow(/leave addressed out/);
  });

  it("answers the note on a document as a whole by its path", async () => {
    await store.setNote(adr(), { text: "Overall fine.", requestedStatus: null });
    await folio.reply({ path: adr(), text: "Thanks.", addressed: true }, "Claude Code");
    expect((await records())[0]?.documentNote?.replies?.[0]?.text).toBe("Thanks.");
  });

  it("refuses an unknown or malformed note", async () => {
    await note("Why?");
    const refused = (request: Parameters<Folio["reply"]>[0]) => expect(folio.reply(request, "X")).rejects.toBeInstanceOf(FolioError);
    await refused({ noteId: "ffffffff", text: "Hi" });
    await refused({ noteId: "xyz", text: "Hi" });
    await refused({ text: "Hi" });
    await refused({ path: path.join(root, "README.md"), text: "Hi" }); // no note on it
    await refused({ path: os.tmpdir(), text: "Hi" });
    await store.setNote(adr(), { text: "Overall fine.", requestedStatus: null });
    await refused({ path: adr(), text: "Hi", passage: "Postgres" });
  });
});

describe("addNotes", () => {
  it("puts the agent's questions on passages, and sends them back once the user answers", async () => {
    const said = await folio.addNotes(
      {
        path: "docs/adr.md",
        notes: [
          { passage: "store events in Postgres", text: "Postgres or SQLite?", kind: "decision", options: ["Postgres", "SQLite"] },
          { passage: "one table per aggregate", text: "Assumed one schema.", kind: "comment" },
        ],
      },
      "Claude Code",
    );
    expect(said).toMatch(/^Added 2 notes on .*adr\.md \([0-9a-f]{8}, [0-9a-f]{8}\)\. The user answers in Folio/);
    const [decision, comment] = (await records())[0]?.highlights ?? [];
    expect([decision?.author, decision?.state, comment?.state]).toEqual([{ kind: "agent", name: "Claude Code" }, "sent", "addressed"]);
    // Waiting on the user: not sent, nor counted as waiting on the agent
    expect(await folio.reviewNotes({}, "Claude Code")).toBeNull();
    expect((await folio.listDocuments({ withOpenNotes: true })).length).toBe(0);

    // The user picks: the answer goes with the next notes
    await store.reply(adr(), decision?.id ?? "", { author: { kind: "user" }, text: "Postgres", choice: 0 });
    const sent = await folio.reviewNotes({}, "Claude Code");
    expect(sent?.text).toContain("Decision from Claude Code: Postgres or SQLite?");
    expect(sent?.text).toContain("My choice: 1. Postgres");
    expect(readFileSync(adr(), "utf8")).toBe(ADR);
  });

  it("saves nothing when a passage isn't in the document", async () => {
    const add = (p: string, passage: string) => folio.addNotes({ path: p, notes: [{ passage, text: "Why?", kind: "question" }] }, "X");
    await expect(add(adr(), "Postgres, two tables")).rejects.toThrow("Note 1: the passage isn't in the document. Nothing was saved: copy");
    await expect(add(path.join(root, "node_modules", "dep.md"), "Not listed")).rejects.toThrow(/Not a Markdown document Folio lists/);
    await expect(add(os.tmpdir(), "x")).rejects.toBeInstanceOf(FolioError);
    expect(await records()).toEqual([]);
  });
});

describe("documents on another branch", () => {
  it("keeps the marks of a document that's only on another branch where they are", async () => {
    const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env });
    // feature/x renames docs/old/spec.md to docs/spec.md without edits
    mkdirSync(path.join(root, "docs", "old"));
    writeFileSync(path.join(root, "docs", "old", "spec.md"), "# Spec\n\nShip it.\n");
    git("init", "-q", "-b", "main");
    git("add", "docs/old/spec.md");
    git("commit", "-q", "-m", "spec");
    git("checkout", "-q", "-b", "feature/x");
    git("mv", "docs/old/spec.md", "docs/spec.md");
    git("commit", "-q", "-m", "move");
    await store.addBookmark(path.join(root, "docs", "spec.md"), { heading: null });
    // Back on main, the marked file is gone and an identical one is there
    git("checkout", "-q", "main");

    await folio.listDocuments();
    expect((await records()).map((record) => record.path)).toEqual([file("docs/spec.md")]);
  });
});

describe("agentName", () => {
  it("names known clients and tidies others", () => {
    expect(agentName("claude-code")).toBe("Claude Code");
    expect(agentName("my-agent")).toBe("My Agent");
    expect(agentName("Some Tool")).toBe("Some Tool");
    expect(agentName(undefined)).toBe("Agent");
  });
});

describe("waitForSend", () => {
  const send = (highlightIds: string[]) =>
    store.send(adr(), { roundId: newRoundId(), highlightIds, documentNote: false, markSent: true, via: "send", client: "Claude Code" });
  // The background command speaks for its server: here a made-up session
  const SESSION = 424242;
  const presence = () => JSON.parse(readFileSync(path.join(dataDir, "agents", `${SESSION}.json`), "utf8")) as Record<string, unknown>;
  const command = () => new Folio({ root, dataDir, settings: () => settings, watch: false, session: SESSION });

  it("wakes on a send without taking the notes, as the server's session", async () => {
    const h = await note("Why not a single table?");
    const since = new Date().toISOString();
    const waiting = command().waitForSend({ since, timeoutMs: 5_000, alive: () => true }, "Claude Code");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(presence()).toMatchObject({ pid: SESSION, state: "waiting", since });
    expect(Date.parse(String(presence()["until"]))).toBeLessThanOrEqual(Date.now() + 5_000);

    await send([h.id]);
    expect(await waiting).toBe("sent");
    // Not picked: the server's fetch takes them, at once
    expect((await records())[0]?.rounds?.[0]?.picked).toBeUndefined();
    const server = new Folio({ root, dataDir, settings: () => settings, watch: false, session: SESSION });
    const fetched = await server.waitForReview({ since, timeoutMs: 1_000 }, "Claude Code");
    expect(typeof fetched === "object" && fetched?.notes).toBe(1);
    expect(presence()).toMatchObject({ state: "working" });

    // The next background wait from the fetch's since doesn't wake on that round again
    const again = typeof fetched === "object" && fetched !== null ? fetched.since : "";
    expect(await command().waitForSend({ since: again, timeoutMs: 300 }, "Claude Code")).toBeNull();
  });

  it("gives a round to the session it's for, not to another one on the same folder", async () => {
    const h = await note("Why not a single table?");
    const since = new Date().toISOString();
    const session = (pid: number) => new Folio({ root, dataDir, settings: () => settings, watch: false, session: pid });
    const theirs = session(SESSION);
    const other = session(SESSION + 1);
    await store.send(adr(), {
      roundId: newRoundId(), highlightIds: [h.id], documentNote: false, markSent: true, via: "send", client: "Claude Code", to: SESSION,
    });

    // The other session first: neither of its waits takes the round, or marks it picked
    expect(await session(SESSION + 1).waitForSend({ since, timeoutMs: 300 }, "Claude Code")).toBeNull();
    expect(await other.waitForReview({ since, timeoutMs: 300 }, "Claude Code")).toBeNull();
    expect((await records())[0]?.rounds?.[0]).toMatchObject({ to: SESSION });
    expect((await records())[0]?.rounds?.[0]?.picked).toBeUndefined();

    expect(await command().waitForSend({ since, timeoutMs: 1_000 }, "Claude Code")).toBe("sent");
    const fetched = await theirs.waitForReview({ since, timeoutMs: 1_000 }, "Claude Code");
    expect(typeof fetched === "object" && fetched?.notes).toBe(1);
  });

  it("ends when the app stops the loop, or the server is gone", async () => {
    const since = new Date().toISOString();
    const waiting = command().waitForSend({ since, timeoutMs: 5_000 }, "Claude Code");
    await new Promise((resolve) => setTimeout(resolve, 100));
    await requestStop(dataDir, SESSION);
    expect(await waiting).toBe("ended");
    expect(() => presence()).toThrow();

    expect(await command().waitForSend({ since, timeoutMs: 5_000, alive: () => false }, "Claude Code")).toBe("gone");
    expect(() => presence()).toThrow();
  });

  it("wakes on a message, which the fetch takes", async () => {
    const since = new Date().toISOString();
    const waiting = command().waitForSend({ since, timeoutMs: 5_000, alive: () => true }, "Claude Code");
    await new Promise((resolve) => setTimeout(resolve, 100));
    await postMessage(dataDir, SESSION, "Stop the loop.");
    expect(await waiting).toBe("sent");
    // Still there for the fetch
    expect(await messagesFor(dataDir, SESSION)).toHaveLength(1);
    const server = new Folio({ root, dataDir, settings: () => settings, watch: false, session: SESSION });
    const fetched = await server.waitForReview({ since, timeoutMs: 1_000 }, "Claude Code");
    expect(typeof fetched === "object" && fetched?.message).toBe("Stop the loop.");
  });
});

describe("messages kept as requests", () => {
  const ID = "1a2b3c4d-0000-4000-8000-000000000001";
  /** What the app does when Send gives a message to this session (request-answers.md). */
  async function request(id = ID, text = "Implement it"): Promise<void> {
    await writeRequest(dataDir, {
      id,
      at: new Date().toISOString(),
      kind: "message",
      text,
      workspace: realPath(root),
      to: [{ pid: process.pid, client: "Claude Code" }],
    });
    await postMessage(dataDir, process.pid, text, undefined, { id });
  }
  const take = async () => {
    const sent = await folio.waitForReview({ since: new Date(Date.now() - 1000).toISOString(), timeoutMs: 5_000 }, "Claude Code");
    if (typeof sent === "string" || sent === null) throw new Error("No message");
    return sent;
  };

  it("gives a kept message its id, and records that this session took it", async () => {
    await request();
    const sent = await take();
    expect(sent.text).toBe("Message from the user (message 1a2b3c4d): Implement it");
    expect(sent.requests).toEqual(["1a2b3c4d"]);
    const [kept] = await readRequests(dataDir, null);
    expect(kept?.agent).toMatchObject({ takenBy: "Claude Code", answers: [] });
  });

  it("gives no id to a message the app keeps no request for", async () => {
    await postMessage(dataDir, process.pid, "From an older app");
    const sent = await take();
    expect(sent.text).toBe("Message from the user: From an older app");
    expect(sent.requests).toBeUndefined();
  });

  it("names the request a message answers", async () => {
    await writeRequest(dataDir, {
      id: "9f8e7d6c-0000-4000-8000-000000000002",
      at: new Date().toISOString(),
      kind: "message",
      text: "Commit anyway",
      workspace: realPath(root),
      to: [{ pid: process.pid, client: "Claude Code" }],
      inReplyTo: ID,
    });
    await postMessage(dataDir, process.pid, "Commit anyway", undefined, { id: "9f8e7d6c-0000-4000-8000-000000000002", inReplyTo: ID });
    const sent = await take();
    expect(sent.text).toBe("Message from the user (message 9f8e7d6c), answering message 1a2b3c4d: Commit anyway");
  });

  it("keeps the agent's answer beside the request", async () => {
    await request();
    expect(await folio.reply({ messageId: "1a2b3c4d", text: "Committed abc123 on feat/x.", addressed: true }, "Claude Code")).toBe(
      "Answered message 1a2b3c4d, marked done.",
    );
    expect(await folio.reply({ messageId: "1a2b3c4d", text: "The tests fail. Commit anyway?", options: ["Commit", "Don't"] }, "Claude Code")).toContain(
      "the user answers in Folio",
    );
    const [kept] = await readRequests(dataDir, null);
    expect(kept?.agent?.done).toBe(true);
    expect(kept?.agent?.answers.map((a) => [a.text, a.options])).toEqual([
      ["Committed abc123 on feat/x.", undefined],
      ["The tests fail. Commit anyway?", ["Commit", "Don't"]],
    ]);
    // Nothing goes in the marks
    expect(await records()).toEqual([]);
  });

  it("refuses an unknown message, a bad id, and a passage", async () => {
    await expect(folio.reply({ messageId: "deadbeef", text: "Done" }, "Claude Code")).rejects.toThrow(/No message deadbeef kept in Folio/);
    await expect(folio.reply({ messageId: "nope", text: "Done" }, "Claude Code")).rejects.toThrow(FolioError);
    await request();
    await expect(folio.reply({ messageId: "1a2b3c4d", text: "Done", passage: "x" }, "Claude Code")).rejects.toThrow(/passage/);
    await expect(folio.reply({ messageId: "1a2b3c4d", text: "Done", options: ["A", "B"], addressed: true }, "Claude Code")).rejects.toThrow(
      /leave addressed out/,
    );
  });
});

describe("progress on a message", () => {
  const ID = "1a2b3c4d-0000-4000-8000-000000000001";
  const kept = async () => (await readRequests(dataDir, null))[0]?.agent;
  beforeEach(async () => {
    await writeRequest(dataDir, {
      id: ID,
      at: new Date().toISOString(),
      kind: "message",
      text: "Implement it",
      workspace: realPath(root),
      to: [{ pid: process.pid, client: "Claude Code" }],
    });
  });

  it("keeps the latest line, on one line, until the answer", async () => {
    await folio.progress({ messageId: "1a2b3c4d", text: "Reading the code" }, "Claude Code");
    expect(await folio.progress({ messageId: "1a2b3c4d", text: " Running\nthe tests " }, "Claude Code")).toBe("Shown.");
    expect((await kept())?.progress?.text).toBe("Running the tests");
    await folio.reply({ messageId: "1a2b3c4d", text: "Done.", addressed: true }, "Claude Code");
    expect((await kept())?.progress).toBeUndefined();
    await expect(folio.progress({ messageId: "1a2b3c4d", text: "More" }, "Claude Code")).rejects.toThrow(/already answered/);
  });

  it("refuses an unknown message, a long line and an empty one", async () => {
    await expect(folio.progress({ messageId: "deadbeef", text: "Hi" }, "Claude Code")).rejects.toThrow(/No message deadbeef/);
    await expect(folio.progress({ messageId: "1a2b3c4d", text: "x".repeat(201) }, "Claude Code")).rejects.toThrow(/200 at most/);
    await expect(folio.progress({ messageId: "1a2b3c4d", text: " \n" }, "Claude Code")).rejects.toThrow(FolioError);
  });

  it("renews the presence of a session that works, and leaves one that waits", async () => {
    await postMessage(dataDir, process.pid, "Implement it", undefined, { id: ID });
    await folio.waitForReview({ since: new Date(Date.now() - 1000).toISOString(), timeoutMs: 5_000 }, "Claude Code");
    const before = await readPresence(dataDir, process.pid);
    expect(before?.state).toBe("working");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await folio.progress({ messageId: "1a2b3c4d", text: "Running the tests" }, "Claude Code");
    const after = await readPresence(dataDir, process.pid);
    expect(after).toMatchObject({ state: "working", since: before?.since, started: before?.started });
    expect(Date.parse(after?.updated ?? "")).toBeGreaterThan(Date.parse(before?.updated ?? ""));

    await folio.waitForReview({ timeoutMs: 0 }, "Claude Code");
    await folio.progress({ messageId: "1a2b3c4d", text: "Still here" }, "Claude Code");
    expect((await readPresence(dataDir, process.pid))?.state).toBe("waiting");
  });
});

describe("screenshots", () => {
  const shots = (n: number) => Promise.all(Array.from({ length: n }, (_, i) => store.images.save(png(100 + i, 100))));

  it("gives the new ones with the notes, at most 5, and the others by path", async () => {
    const all = await shots(6);
    await note("Look", { images: all.slice(0, 5) });
    await store.setNote(adr(), { text: "Overall", requestedStatus: null, images: all.slice(5) });
    const got = await folio.reviewNotes({}, "Claude Code");
    expect(got?.images).toHaveLength(5);
    expect(got?.images?.[0]).toEqual({ label: `Image 1, the note on adr.md: ${all[5]?.sha1}.png`, sha1: all[5]?.sha1, type: "png" });
    for (const image of all) expect(got?.text).toContain(path.join(dataDir, "images", `${image.sha1}.png`));
  });

  it("doesn't show again what the agent answered", async () => {
    const [before, after] = await shots(2);
    const h = await note("Look", { images: [before] });
    await store.reply(adr(), h.id, { author: { kind: "agent", name: "Claude Code" }, text: "Done", addressed: true });
    await store.reply(adr(), h.id, { author: { kind: "user" }, text: "Still", images: [after] });
    const got = await folio.reviewNotes({}, "Claude Code");
    expect(got?.images?.map((i) => i.sha1)).toEqual([after?.sha1]);
  });

  it("never gives a private note's", async () => {
    await note("Mine", { images: await shots(1), private: true });
    expect(await folio.reviewNotes({}, "Claude Code")).toBeNull();
  });

  it("come with a message", async () => {
    const images = await shots(1);
    const since = new Date(Date.now() - 1000).toISOString();
    await postMessage(dataDir, process.pid, "Look at this", undefined, { images });
    const sent = await folio.waitForReview({ since, timeoutMs: 1000 }, "Claude Code");
    expect(sent).toMatchObject({ notes: 0, images: [{ label: `Image 1, the user's message: ${images[0]?.sha1}.png`, sha1: images[0]?.sha1 }] });
  });
});
