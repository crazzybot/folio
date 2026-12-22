import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
let id = "";

const socket = () => daemon.files.socket;
const call = <T>(method: string, route: string, body?: unknown) => callSocket<T>(socket(), method, route, body);

/** The desktop app: it holds the server, and answers `trash` events by removing the folder (or refusing). */
function desktopApp(answer: "trash" | "refuse" = "trash"): Promise<{ events: Record<string, unknown>[]; close: () => void }> {
  return new Promise((resolve) => {
    const events: Record<string, unknown>[] = [];
    const request = http.request({ socketPath: socket(), method: "GET", path: "/hold", agent: false }, (res) => {
      let buffer = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf("\n")) >= 0) {
          const event = JSON.parse(buffer.slice(0, end)) as Record<string, unknown>;
          buffer = buffer.slice(end + 1);
          events.push(event);
          if (event["event"] === "trash") {
            if (answer === "trash") rmSync(String(event["folder"]), { recursive: true, force: true });
            void call("POST", "/desktop/trashed", { id: event["id"], error: answer === "trash" ? null : "No Trash here" });
          }
        }
      });
      resolve({ events, close: () => request.destroy() });
    });
    request.end();
  });
}

/** A folder with a note in Folio's data, then gone from the disk: a row Stored data can remove or move. */
async function goneFolder(): Promise<{ rowId: string; name: string }> {
  const opened = await call<{ id: string }>("POST", "/w", { root });
  id = opened.body.id;
  // As the page does at load: the folder is recorded as one opened in Folio
  await call("GET", `/api/w/${id}/reads`);
  expect((await call("POST", `/api/w/${id}/marks/${PLAIN}/highlights`, { ...highlight, note: "Keep?" })).status).toBe(200);
  await daemon.workspaces.close(id);
  const moved = `${root}-moved`;
  cpSync(root, moved, { recursive: true });
  rmSync(root, { recursive: true, force: true });
  const listed = await call<{ rows: { id: string; name: string | null; state: string }[] }>("GET", "/stored");
  const row = listed.body.rows.find((r) => r.name === path.basename(root));
  expect(row?.state).toBe("not-found");
  return { rowId: row?.id ?? "", name: path.basename(root) };
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-shell-"));
  root = path.join(dataDir, "project");
  cpSync(FIXTURE, root, { recursive: true });
  daemon = new Daemon({ dataDir });
  await daemon.start();
});

afterEach(async () => {
  daemon.stop(false);
  await sleep(50);
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe("the desktop app's routes", () => {
  it("removes a folder's data after the app's confirmation, through the app's Trash", async () => {
    const app = await desktopApp();
    const { rowId } = await goneFolder();
    const asked = await call<{ status: string; id: string; message: string; forGood: { message: string } }>("POST", "/stored/confirm", { rowId, part: "all" });
    expect(asked.body.status).toBe("ask");
    expect(asked.body.message).toContain("project");
    const removed = await call<{ status: string }>("POST", "/stored/remove", { id: asked.body.id, how: "trash" });
    expect(removed.body).toEqual({ status: "removed", kept: 0 });
    expect(app.events.some((e) => e["event"] === "trash")).toBe(true);
    expect((await call<{ rows: { name: string | null }[] }>("GET", "/stored")).body.rows.some((r) => r.name === "project")).toBe(false);
    // A confirmation is used once
    expect((await call<{ status: string }>("POST", "/stored/remove", { id: asked.body.id, how: "trash" })).body.status).toBe("failed");
    app.close();
  });

  it("puts everything back when the Trash can't be used, and deletes for good without it", async () => {
    const app = await desktopApp("refuse");
    const { rowId } = await goneFolder();
    const asked = await call<{ id: string }>("POST", "/stored/confirm", { rowId, part: "all" });
    const refused = await call<{ status: string; message: string }>("POST", "/stored/remove", { id: asked.body.id, how: "trash" });
    expect(refused.body.status).toBe("failed");
    expect(refused.body.message).toMatch(/^Nothing was removed/);
    expect((await call<{ rows: { name: string | null }[] }>("GET", "/stored")).body.rows.some((r) => r.name === "project")).toBe(true);
    const again = await call<{ id: string }>("POST", "/stored/confirm", { rowId, part: "all" });
    expect((await call<{ status: string }>("POST", "/stored/remove", { id: again.body.id, how: "for-good" })).body.status).toBe("removed");
    expect(readdirSync(dataDir).some((n) => n.startsWith("removing-") || n.startsWith("deleting-"))).toBe(false);
    app.close();
  });

  it("refuses the open folder's data", async () => {
    const opened = await call<{ id: string }>("POST", "/w", { root });
    await call("GET", `/api/w/${opened.body.id}/reads`);
    expect((await call("POST", `/api/w/${opened.body.id}/marks/${PLAIN}/highlights`, highlight)).status).toBe(200);
    const listed = await call<{ rows: { id: string; name: string | null }[] }>("GET", `/stored?open=${encodeURIComponent(root)}`);
    const row = listed.body.rows.find((r) => r.name === "project");
    const asked = await call<{ status: string; message: string }>("POST", "/stored/confirm", { rowId: row?.id, part: "all", open: root });
    expect(asked.body).toEqual({ status: "failed", message: "It's in the open folder. Open another folder first." });
  });

  it("moves a folder's data to where it is now", async () => {
    const { rowId } = await goneFolder();
    const planned = await call<{ status: string; id: string; warning: boolean }>("POST", "/stored/plan-move", { rowId, to: `${root}-moved` });
    expect(planned.body.status).toBe("ask");
    expect(planned.body.warning).toBe(false);
    expect((await call<{ status: string; to: string }>("POST", "/stored/move", { id: planned.body.id })).body).toMatchObject({ status: "moved", to: "project-moved" });
    const rows = (await call<{ rows: { name: string | null; state: string }[] }>("GET", "/stored")).body.rows;
    expect(rows.find((r) => r.name === "project-moved")?.state).toBe("found");
  });

  it("keeps Stored data off the TCP listener", async () => {
    const port = daemon.info?.port ?? 0;
    expect((await fetch(`http://127.0.0.1:${port}/stored`)).status).toBe(404);
    expect((await fetch(`http://127.0.0.1:${port}/stored/confirm`, { method: "POST", body: "{}" })).status).toBe(404);
  });

  it("counts the app's event streams apart from tabs", async () => {
    const opened = await call<{ id: string }>("POST", "/w", { root });
    const request = http.request({ socketPath: socket(), method: "GET", path: `/api/w/${opened.body.id}/events`, agent: false });
    request.end();
    await sleep(100);
    expect(daemon.workspaces.tabs(opened.body.id)).toBe(0);
    expect(daemon.workspaces.get(opened.body.id)).toBeDefined();
    request.destroy();
  });

  it("keeps Compare With for the app, over the socket only", async () => {
    expect((await call("POST", "/git-base", { repository: "/repo", base: "develop" })).status).toBe(200);
    expect((await call("POST", "/git-base/adopt", { bases: { "/repo": "older", "/other": "release" } })).status).toBe(200);
    expect(JSON.parse(readFileSync(path.join(dataDir, "git-bases.json"), "utf8"))).toEqual({ "/other": "release", "/repo": "develop" });
    expect((await call("POST", "/git-base", { repository: "relative", base: "x" })).status).toBe(400);
    const port = daemon.info?.port ?? 0;
    expect((await fetch(`http://127.0.0.1:${port}/git-base`, { method: "POST", body: "{}" })).status).toBe(404);
  });

  it("tells the app when there's nothing to trash it with", async () => {
    await expect(daemon.shells.trash(path.join(dataDir, "x"))).rejects.toThrow("The Folio app isn't running");
    expect(existsSync(dataDir)).toBe(true);
  });
});
