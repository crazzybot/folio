import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesktopApp } from "../../core/src/desktopApp";
import { findServer } from "../src/serve/client";
import { Daemon } from "../src/serve/daemon";
import { browserCommand, openWorkspace } from "../src/serve/open";
import type { OpenDeps } from "../src/serve/open";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const app: DesktopApp = { version: 1, executable: "/Applications/Folio.app/Contents/MacOS/Folio", bundle: "/Applications/Folio.app", appVersion: "0.22.0", started: "" };

let dataDir = "";
let root = "";
let daemon: Daemon;

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "fo-"));
  root = path.join(dataDir, "project");
  mkdirSync(root);
  writeFileSync(path.join(root, "a.md"), "# A\n");
  writeFileSync(path.join(dataDir, "settings.json"), "{}\n");
  daemon = new Daemon({ dataDir });
  await daemon.start();
});

afterEach(async () => {
  daemon.stop(false);
  await sleep(50);
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

function deps(overrides: Partial<OpenDeps> = {}): OpenDeps & { opened: string[] } {
  const opened: string[] = [];
  return {
    opened,
    desktopApp: () => null,
    running: () => findServer(dataDir),
    openInDesktop: vi.fn(async () => {}),
    server: async () => {
      const found = await findServer(dataDir);
      if (found === null) throw new Error("No server");
      return found;
    },
    openUrl: async (url) => {
      opened.push(url);
      return true;
    },
    ...overrides,
  };
}

/** A desktop app connected to the server: the events its held request gets. */
function desktopShell(): Promise<{ events: unknown[]; close: () => void }> {
  return new Promise((resolve) => {
    const events: unknown[] = [];
    const request = http.request({ socketPath: daemon.files.socket, method: "GET", path: "/hold", agent: false }, (res) => {
      let buffer = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf("\n")) >= 0) {
          events.push(JSON.parse(buffer.slice(0, end)));
          buffer = buffer.slice(end + 1);
        }
      });
      resolve({ events, close: () => request.destroy() });
    });
    request.end();
  });
}

describe("folio_open", () => {
  it("tells a running desktop app connected to the server to open the folder", async () => {
    const shell = await desktopShell();
    const d = deps({ desktopApp: () => app });
    expect(await openWorkspace(root, {}, d)).toEqual({ kind: "desktop", app: null });
    await sleep(50);
    expect(shell.events.at(-1)).toEqual({ event: "open", root });
    // Not launched again, and no tab
    expect(d.openInDesktop).not.toHaveBeenCalled();
    expect(d.opened).toEqual([]);
    // --browser: a tab all the same
    expect((await openWorkspace(root, { browser: true }, d)).kind).toBe("tab");
    expect(shell.events.filter((e) => (e as { event?: string }).event === "open")).toHaveLength(1);
    shell.close();
  });


  it("opens the desktop app when it's installed", async () => {
    const d = deps({ desktopApp: () => app });
    expect(await openWorkspace(root, {}, d)).toEqual({ kind: "desktop", app });
    expect(d.openInDesktop).toHaveBeenCalledWith(app, root);
    expect(d.opened).toEqual([]);
  });

  it("opens a tab without the app, with --browser, or when the app won't start", async () => {
    for (const [d, browser] of [
      [deps(), false],
      [deps({ desktopApp: () => app }), true],
      [deps({ desktopApp: () => app, openInDesktop: async () => Promise.reject(new Error("gone")) }), false],
    ] as const) {
      const opened = await openWorkspace(root, { browser }, d);
      expect(opened.kind).toBe("tab");
      expect(d.opened).toHaveLength(1);
      expect(d.opened[0]).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/w\/[0-9a-f]{16}#token=/);
    }
  });

  it("gives the link when no browser opens", async () => {
    const opened = await openWorkspace(root, {}, deps({ openUrl: async () => false }));
    expect(opened.kind).toBe("link");
  });

  it("asks a tab already on the workspace for attention, rather than opening another", async () => {
    const first = deps();
    await openWorkspace(root, {}, first);
    const url = new URL(first.opened[0] ?? "");
    const id = url.pathname.split("/")[2] ?? "";
    const token = url.hash.slice("#token=".length);
    // The tab's event stream
    const events: string[] = [];
    const request = http.get({ host: "127.0.0.1", port: url.port, path: `/api/w/${id}/events`, headers: { "x-folio-token": token } }, (res) => {
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => events.push(chunk));
    });
    await sleep(100);

    const again = deps();
    expect((await openWorkspace(root, {}, again)).kind).toBe("attention");
    expect(again.opened).toEqual([]);
    await sleep(100);
    expect(events.join("")).toContain("event: workspace:attention");
    request.destroy();
  });

  it("opens links the system's way", () => {
    expect(browserCommand("http://x/", "darwin")).toEqual({ command: "open", args: ["http://x/"] });
    expect(browserCommand("http://x/", "win32").command).toBe("rundll32");
    expect(browserCommand("http://x/", "linux").command).toBe("xdg-open");
  });
});
