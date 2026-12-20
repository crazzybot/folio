import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { callSocket } from "../src/serve/client";
import { Daemon } from "../src/serve/daemon";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let dataDir = "";
let daemon: Daemon;
let port = 0;
let id = "";
let token = "";

/** A GET as the browser sends it, with the raw path (fetch would normalize `..`). */
function get(route: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const request = http.get({ host: "127.0.0.1", port, path: route, headers }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    request.on("error", reject);
  });
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "fu-"));
  const ui = path.join(dataDir, "ui");
  mkdirSync(path.join(ui, "assets"), { recursive: true });
  writeFileSync(path.join(ui, "index.html"), "<!doctype html><title>Folio</title>");
  writeFileSync(path.join(ui, "assets", "index-abc.js"), "console.log(1)");
  writeFileSync(path.join(ui, "assets", "notes.sh"), "echo no");
  writeFileSync(path.join(dataDir, "secret.json"), "{}");
  const root = path.join(dataDir, "workspace");
  mkdirSync(root);
  writeFileSync(path.join(dataDir, "settings.json"), "{}\n");
  daemon = new Daemon({ dataDir, uiDir: ui });
  await daemon.start();
  port = daemon.info?.port ?? 0;
  ({ id, token } = (await callSocket<{ id: string; token: string }>(daemon.files.socket, "POST", "/w", { root })).body);
});

afterEach(async () => {
  daemon.stop(false);
  await sleep(50);
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe("the UI", () => {
  it("serves a workspace's pages as the app's page, with the CSP", async () => {
    for (const route of [`/w/${id}`, `/w/${id}/doc/abc`]) {
      const page = await get(route);
      expect(page.status).toBe(200);
      expect(page.body).toContain("<title>Folio</title>");
      expect(page.headers["content-security-policy"]).toContain("script-src 'self'");
      expect(page.headers["cache-control"]).toBe("no-store");
    }
  });

  it("serves the assets, long cached", async () => {
    const asset = await get("/assets/index-abc.js");
    expect(asset.status).toBe(200);
    expect(asset.headers["content-type"]).toContain("text/javascript");
    expect(asset.headers["cache-control"]).toContain("immutable");
  });

  it("serves nothing outside the UI's folder, or of another type", async () => {
    expect((await get("/../secret.json")).status).toBe(404);
    expect((await get("/assets/..%2F..%2Fsecret.json")).status).toBe(404);
    expect((await get("/assets/notes.sh")).status).toBe(404);
    // The page only at a workspace's address
    expect((await get("/index.html")).status).toBe(404);
  });
});

describe("the browser's view state", () => {
  it("is kept for every tab, and needs a token", async () => {
    const headers = { "x-folio-token": token, "content-type": "application/json" };
    const patch = await fetch(`http://127.0.0.1:${port}/api/w/${id}/view-state`, { method: "PATCH", headers, body: JSON.stringify({ "sidebar.width": "300" }) });
    expect(patch.status).toBe(204);
    const read = await fetch(`http://127.0.0.1:${port}/api/w/${id}/view-state`, { headers });
    expect(await read.json()).toEqual({ "sidebar.width": "300" });
    expect((await fetch(`http://127.0.0.1:${port}/api/w/${id}/view-state`)).status).toBe(401);
  });
});
