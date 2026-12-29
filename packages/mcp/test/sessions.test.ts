import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesFor, postMessage, presenceFile, requestStop } from "../../core/src/agents";
import { MarksStore, newRoundId } from "../../core/src/marks";
import { readRequests, writeRequest } from "../../core/src/requests";
import { FolioError } from "../src/folio";
import { RemoteFolio } from "../src/remote";
import { callSocket } from "../src/serve/client";
import { Daemon } from "../src/serve/daemon";
import { workspaceId } from "../src/serve/workspaces";
import { waitForSend, waitLine } from "../src/wait";

const FIXTURE = path.join(__dirname, "..", "..", "..", "tests", "fixtures", "workspace");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// Sessions stand for MCP processes by their ids; the server doesn't check they run
const PID = 424_242;
const OTHER = 424_243;

let dataDir = "";
let root = "";
let daemon: Daemon;
let remotes: RemoteFolio[] = [];

/** An MCP process's session on the test's server. */
function remote(session = PID): RemoteFolio {
  const folio = new RemoteFolio({
    root,
    dataDir,
    session,
    env: { panelSession: "s1" },
    command: { node: process.execPath, script: "unused" },
    connect: () => Promise.resolve({ socket: daemon.files.socket }),
  });
  remotes.push(folio);
  return folio;
}

const doc = () => path.join(root, "docs", "plain.md");
const store = () => new MarksStore(dataDir);

/** A note on docs/plain.md. */
const note = (text: string) =>
  store().addHighlight(doc(), { color: "yellow", note: text, quote: { exact: "No headings", prefix: "", suffix: " here." }, position: { start: 0, end: 11 } });

/** What Send in the Send dialog records: a round for the agent. */
const send = (ids: string[]) => store().send(doc(), { roundId: newRoundId(), highlightIds: ids, documentNote: false, markSent: true, via: "send", client: "Claude Code" });

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "fs-"));
  root = path.join(dataDir, "workspace");
  cpSync(FIXTURE, root, { recursive: true });
  writeFileSync(path.join(dataDir, "settings.json"), "{}\n");
  daemon = new Daemon({ dataDir, closeGraceMs: 100, settings: () => ({}) });
  await daemon.start();
});

afterEach(async () => {
  for (const r of remotes.splice(0)) r.close();
  daemon.stop(false);
  await sleep(50);
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe("sessions", () => {
  it("attaches an MCP process to the workspace of its root, and counts it as a client", async () => {
    await remote().ready();
    expect(daemon.sessions.pids()).toEqual([PID]);
    expect(daemon.clients).toBe(1);
    expect(daemon.workspaces.get(workspaceId(root))).toBeDefined();
    // Not a tab: /folio:open still opens one
    expect(daemon.workspaces.tabs(workspaceId(root))).toBe(0);
  });

  it("keeps two sessions on one workspace, which closes once both have gone", async () => {
    const [one, two] = [remote(PID), remote(OTHER)];
    await Promise.all([one.ready(), two.ready()]);
    expect(daemon.sessions.pids().sort()).toEqual([PID, OTHER]);
    expect(daemon.workspaces.all()).toHaveLength(1);
    one.close();
    await sleep(250);
    expect(daemon.sessions.pids()).toEqual([OTHER]);
    expect(daemon.workspaces.get(workspaceId(root))).toBeDefined();
    two.close();
    await sleep(250);
    expect(daemon.sessions.pids()).toEqual([]);
    expect(daemon.workspaces.all()).toHaveLength(0);
    expect(daemon.clients).toBe(0);
  });

  it("ends a session whose process dies: its presence and its messages go", async () => {
    const session = remote();
    const abort = new AbortController();
    const waiting = session.waitForReview({ timeoutMs: 10_000, signal: abort.signal }, "Claude Code");
    await sleep(200);
    // Its presence is still written, for the desktop app, with where the agent runs
    expect(existsSync(presenceFile(dataDir, PID))).toBe(true);
    await postMessage(dataDir, PID, "Nobody will take this");
    // The process dies: its connections close
    abort.abort();
    session.close();
    expect(await waiting).toBeNull();
    await sleep(200);
    expect(daemon.sessions.pids()).toEqual([]);
    expect(existsSync(presenceFile(dataDir, PID))).toBe(false);
    expect(await messagesFor(dataDir, PID)).toEqual([]);
  });

  it("holds the server for a client that isn't a session, the desktop app, on the socket only", async () => {
    const held = await new Promise<http.ClientRequest>((resolve) => {
      const request = http.request({ socketPath: daemon.files.socket, method: "GET", path: "/hold", agent: false });
      request.on("response", () => resolve(request));
      request.end();
    });
    await sleep(50);
    expect(daemon.clients).toBe(1);
    held.destroy();
    await sleep(100);
    expect(daemon.clients).toBe(0);
    const tcp = await fetch(`http://127.0.0.1:${daemon.info?.port}/hold`);
    expect(tcp.status).toBe(404);
  });

  it("refuses a session from a browser tab, and a malformed one", async () => {
    const tcp = await fetch(`http://127.0.0.1:${daemon.info?.port}/api/sessions/${PID}/documents`);
    expect(tcp.status).toBe(404);
    const bad = await callSocket<{ error: string }>(daemon.files.socket, "POST", "/sessions", { pid: "x", root });
    expect(bad.status).toBe(400);
    const outside = await callSocket<{ error: string }>(daemon.files.socket, "POST", "/sessions", { pid: PID, root: "relative/path" });
    expect(outside.status).toBe(400);
  });
});

describe("the tools through the server", () => {
  it("lists documents, gives review notes and keeps replies, as a Folio here does", async () => {
    const session = remote();
    const h = await note("Why no headings?");
    const listed = await session.listDocuments({ withOpenNotes: true });
    expect(listed.map((d) => [path.basename(d.path), d.openNotes])).toEqual([["plain.md", 1]]);

    const notes = await session.reviewNotes({}, "Claude Code");
    expect(notes?.text).toContain(`note ${h.id.slice(0, 8)}`);
    expect(await session.reply({ noteId: h.id.slice(0, 8), text: "Added one.", addressed: true }, "Claude Code")).toContain("addressed");
    const [[, record] = []] = await store().records();
    expect(record?.highlights[0]?.replies?.[0]).toMatchObject({ text: "Added one.", author: { kind: "agent", name: "Claude Code" } });
  });

  it("tells the agent Folio's refusals, and refuses arguments the tool wouldn't take", async () => {
    const session = remote();
    await expect(session.reply({ noteId: "deadbeef", text: "Hi" }, "Claude Code")).rejects.toThrow(new FolioError(`No note deadbeef under ${session.root}`));
    await session.ready();
    const bad = await callSocket<{ error: string }>(daemon.files.socket, "POST", `/api/sessions/${PID}/replies`, { noteId: 7, text: "" });
    expect(bad.status).toBe(400);
    const none = await callSocket<{ error: string }>(daemon.files.socket, "GET", `/api/sessions/${OTHER}/documents`);
    expect(none.status).toBe(404);
  });

  it("takes progress on a message, and checks its length", async () => {
    const session = remote();
    await writeRequest(dataDir, { id: "1a2b3c4d-0000-4000-8000-000000000001", at: new Date().toISOString(), kind: "message", text: "Go", workspace: root, to: [{ pid: PID, client: "Claude Code" }] });
    expect(await session.progress({ messageId: "1a2b3c4d", text: "Running the tests" }, "Claude Code")).toBe("Shown.");
    expect((await readRequests(dataDir, null))[0]?.agent).toMatchObject({ takenBy: "Claude Code", progress: { text: "Running the tests" } });
    const long = await callSocket<{ error: string }>(daemon.files.socket, "POST", `/api/sessions/${PID}/progress`, { messageId: "1a2b3c4d", text: "x".repeat(201) });
    expect(long.status).toBe(400);
  });

  it("tells the agent why when the server is too old for it", async () => {
    // A server from before sessions, in a data folder of its own
    const oldDir = mkdtempSync(path.join(os.tmpdir(), "fs-old-"));
    const old = new Daemon({ dataDir: oldDir, serverVersion: "0.0.1", apiVersion: 1 });
    await old.start();
    try {
      const session = new RemoteFolio({ root, dataDir: oldDir, session: PID, command: { node: process.execPath, script: "unused" } });
      remotes.push(session);
      const refused = session.listDocuments();
      await expect(refused).rejects.toBeInstanceOf(FolioError);
      await expect(refused).rejects.toThrow("Restart Folio Server");
      expect(old.sessions.pids()).toEqual([]);
    } finally {
      old.stop(false);
      await sleep(50);
      rmSync(oldDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });
});

describe("waits on the server", () => {
  it("gives a round the user sends", async () => {
    const session = remote();
    const h = await note("Send me");
    const since = new Date().toISOString();
    const waiting = session.waitForReview({ since, timeoutMs: 10_000 }, "Claude Code");
    await sleep(200);
    await send([h.id]);
    const sent = await waiting;
    expect(typeof sent === "object" && sent?.text).toContain(`note ${h.id.slice(0, 8)}`);
  });

  it("gives a message sent alone", async () => {
    const session = remote();
    const waiting = session.waitForReview({ timeoutMs: 10_000 }, "Claude Code");
    await sleep(200);
    await postMessage(dataDir, PID, "Implement phase 2");
    const sent = await waiting;
    expect(typeof sent === "object" && [sent?.message, sent?.notes]).toEqual(["Implement phase 2", 0]);
  });

  it("says the loop ended when the user ends it in the app", async () => {
    const session = remote();
    const waiting = session.waitForReview({ timeoutMs: 10_000 }, "Claude Code");
    await sleep(200);
    await requestStop(dataDir, PID, "ended");
    expect(await waiting).toBe("ended");
  });

  it("returns empty at the timeout", async () => {
    expect(await remote().waitForReview({ timeoutMs: 300 }, "Claude Code")).toBeNull();
  });

  it("wakes folio-wait on a send, with the command line's flags as before", async () => {
    const session = remote();
    await session.ready();
    const h = await note("Wake me");
    const since = new Date().toISOString();
    // What `folio-mcp wait --root … --session … --since … --client …` runs
    const waiting = waitForSend({ root, dataDir, session: PID, since, client: "Claude Code", timeoutMs: 10_000 });
    await sleep(200);
    expect(existsSync(presenceFile(dataDir, PID))).toBe(true);
    await send([h.id]);
    const result = await waiting;
    expect(result).toBe("sent");
    expect(waitLine(result, since, false)).toContain(`folio_wait_for_review, since: "${since}"`);
    // The fetch takes the round on the server, as the agent's next call does
    const sent = await session.waitForReview({ since, timeoutMs: 1_000 }, "Claude Code");
    expect(typeof sent === "object" && sent?.notes).toBe(1);
  });

  it("waits over the files for a session the server doesn't have", async () => {
    // An MCP process from before sessions: it isn't attached, but it runs
    const h = await note("Old process");
    const since = new Date().toISOString();
    const waiting = waitForSend({ root, dataDir, session: OTHER, since, client: "Claude Code", timeoutMs: 10_000, alive: () => true });
    await sleep(300);
    await send([h.id]);
    expect(await waiting).toBe("sent");
  });

  it("ends folio-wait when the session's process goes", async () => {
    const session = remote();
    await session.ready();
    const waiting = waitForSend({ root, dataDir, session: PID, since: new Date().toISOString(), client: "Claude Code", timeoutMs: 10_000 });
    await sleep(200);
    session.close();
    expect(await waiting).toBe("gone");
  });
});
