import { createHash, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stopFile, writePresence } from "../../core/src/agents";
import { MarksStore, realPath } from "../../core/src/marks";
import { ReadsStore } from "../../core/src/reads";
import { answerRequest, writeRequest } from "../../core/src/requests";
import { stableId } from "../../core/src/scanner";
import { callSocket } from "../src/serve/client";
import { Daemon } from "../src/serve/daemon";

const FIXTURE = path.join(__dirname, "..", "..", "..", "tests", "fixtures", "workspace");
const PLAIN = stableId("docs/plain.md");
const highlight = { color: "yellow", quote: { exact: "No headings", prefix: "", suffix: " here." }, position: { start: 0, end: 11 } };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let dataDir = "";
let root = "";
let daemon: Daemon;
let port = 0;
let id = "";
let token = "";

/** A tab's event stream: the events it got so far, and a way to close it. */
function stream(): Promise<{ events: { name: string; data: unknown }[]; close: () => void }> {
  return new Promise((resolve, reject) => {
    const events: { name: string; data: unknown }[] = [];
    const request = http.get({ host: "127.0.0.1", port, path: `/api/w/${id}/events`, headers: { "x-folio-token": token } }, (res) => {
      let buffer = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const name = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (name !== undefined) events.push({ name, data: data === undefined ? null : JSON.parse(data) });
        }
      });
      resolve({ events, close: () => request.destroy() });
    });
    request.on("error", reject);
  });
}

async function api(method: string, route: string, body?: unknown): Promise<number> {
  const response = await fetch(`http://127.0.0.1:${port}/api/w/${id}/${route}`, {
    method,
    headers: { "x-folio-token": token, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  await response.arrayBuffer();
  return response.status;
}

/** Wait until `events` has one named `name`. */
async function until(events: { name: string }[], name: string, ms = 3000): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (events.some((e) => e.name === name)) return true;
    await sleep(25);
  }
  return false;
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "fe-"));
  root = path.join(dataDir, "workspace");
  cpSync(FIXTURE, root, { recursive: true });
  writeFileSync(path.join(dataDir, "settings.json"), "{}\n");
  daemon = new Daemon({ dataDir });
  await daemon.start();
  port = daemon.info?.port ?? 0;
  ({ id, token } = (await callSocket<{ id: string; token: string }>(daemon.files.socket, "POST", "/w", { root })).body);
});

afterEach(async () => {
  daemon.stop(false);
  await sleep(50);
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe("events", () => {
  it("counts a tab's stream as a client on its workspace", async () => {
    const tab = await stream();
    await sleep(50);
    expect(daemon.clients).toBe(1);
    expect(daemon.workspaces.tabs(id)).toBe(1);
    tab.close();
    await sleep(50);
    expect(daemon.clients).toBe(0);
    expect(daemon.workspaces.tabs(id)).toBe(0);
  });

  it("refuses a stream without the workspace's token", async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/w/${id}/events`);
    expect(response.status).toBe(401);
  });

  it("tells a mark written through the API", async () => {
    const tab = await stream();
    expect(await api("POST", `marks/${PLAIN}/highlights`, highlight)).toBe(200);
    expect(await until(tab.events, "marks:changed")).toBe(true);
    tab.close();
  });

  it("tells a mark another process wrote to the files", async () => {
    const tab = await stream();
    await sleep(300);
    // As an MCP server writes it: its own store on the same folder
    await new MarksStore(dataDir).addHighlight(path.join(root, "docs", "plain.md"), highlight);
    expect(await until(tab.events, "marks:changed")).toBe(true);
    tab.close();
  });

  // What an older MCP server or the desktop app writes beside the server (2.4)
  it("tells reads another process marked", async () => {
    const tab = await stream();
    await sleep(300);
    const file = path.join(root, "docs", "plain.md");
    const sha1 = createHash("sha1").update(readFileSync(file)).digest("hex");
    await new ReadsStore(dataDir).mark(file, sha1);
    expect(await until(tab.events, "reads:changed")).toBe(true);
    tab.close();
  });

  it("tells an agent that started its loop in another process", async () => {
    const tab = await stream();
    await sleep(300);
    // This test's process stands in for the agent's MCP server: it's alive
    await writePresence(dataDir, { pid: process.pid, root, client: "Claude Code", state: "waiting", since: new Date().toISOString(), until: new Date(Date.now() + 60_000).toISOString() });
    expect(await until(tab.events, "agents:changed")).toBe(true);
    tab.close();
  });

  it("tells a message another process sent, and its answer", async () => {
    const tab = await stream();
    await sleep(300);
    const id = randomUUID();
    // Sent from the desktop app
    await writeRequest(dataDir, { id, at: new Date().toISOString(), kind: "message", text: "Hi", workspace: realPath(root), to: [{ pid: process.pid, client: "Claude Code" }] });
    expect(await until(tab.events, "requests:changed")).toBe(true);
    tab.events.length = 0;
    // Answered by an MCP server
    const answer = { id: randomUUID(), author: { kind: "agent" as const, name: "Claude Code" }, text: "Hello", at: new Date().toISOString() };
    expect(await answerRequest(dataDir, id, answer, true)).toBe(true);
    expect(await until(tab.events, "requests:changed")).toBe(true);
    // News of it, for the desktop app's notification
    expect(await until(tab.events, "requests:news")).toBe(true);
    tab.close();
  });

  it("ends a session's review loop for the desktop app, over the socket only", async () => {
    const tab = await stream();
    // Written once the folder is watched: before, only the 15 s recheck finds it
    await sleep(300);
    await writePresence(dataDir, { pid: process.pid, root, client: "Claude Code", state: "waiting", since: new Date().toISOString(), until: new Date(Date.now() + 60_000).toISOString() });
    expect(await until(tab.events, "agents:changed")).toBe(true);
    expect(await api("POST", "agents/end", { pids: [process.pid] })).toBe(404);
    const ended = await callSocket<{ ended: number[] }>(daemon.files.socket, "POST", `/api/w/${id}/agents/end`, { pids: [process.pid, 999_999] });
    expect(ended.body.ended).toEqual([process.pid]);
    expect(existsSync(stopFile(dataDir, process.pid))).toBe(true);
    tab.close();
  });

  it("ends every loop of a workspace the app leaves, unless a tab is open on it", async () => {
    const tab = await stream();
    // Written once the folder is watched: before, only the 15 s recheck finds it
    await sleep(300);
    await writePresence(dataDir, { pid: process.pid, root, client: "Claude Code", state: "waiting", since: new Date().toISOString(), until: new Date(Date.now() + 60_000).toISOString() });
    expect(await until(tab.events, "agents:changed")).toBe(true);
    const leave = () => callSocket<{ ended: number[] }>(daemon.files.socket, "POST", `/api/w/${id}/agents/end`, { leaving: "quit" });
    expect((await leave()).body.ended).toEqual([]);
    expect(existsSync(stopFile(dataDir, process.pid))).toBe(false);
    tab.close();
    await sleep(100);
    expect((await leave()).body.ended).toEqual([process.pid]);
    expect(readFileSync(stopFile(dataDir, process.pid), "utf8")).toContain("quit");
  });

  it("tells a change to the workspace's files", async () => {
    const tab = await stream();
    await sleep(300);
    writeFileSync(path.join(root, "docs", "new.md"), "# New\n");
    expect(await until(tab.events, "workspace:changed")).toBe(true);
    tab.close();
  });

  it("tells a change to the shared settings, with what a page shows", async () => {
    const tab = await stream();
    expect(await api("PATCH", "settings", { theme: "dark" })).toBe(200);
    expect(await until(tab.events, "settings:changed")).toBe(true);
    expect(tab.events.find((e) => e.name === "settings:changed")?.data).toMatchObject({ theme: "dark" });
    tab.close();
  });
});
