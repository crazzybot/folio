import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Workspaces, workspaceId } from "../src/serve/workspaces";
import type { Workspace } from "../../core/src/workspace";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A backend that only records being opened and closed. */
function fakeBackend(log: string[], root: string): Workspace {
  return { open: () => log.push(`open ${path.basename(root)}`), close: async () => void log.push(`close ${path.basename(root)}`) } as unknown as Workspace;
}

let dir = "";
let log: string[] = [];
let workspaces: Workspaces;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "folio-workspaces-"));
  log = [];
  workspaces = new Workspaces((root) => fakeBackend(log, root), 100);
});

afterEach(async () => {
  await workspaces.closeAll();
  rmSync(dir, { recursive: true, force: true });
});

describe("workspaces", () => {
  it("opens the same folder once, by its real path, with one token", () => {
    const folder = path.join(dir, "project");
    mkdirSync(folder);
    symlinkSync(folder, path.join(dir, "link"));
    const first = workspaces.add(folder);
    const again = workspaces.add(path.join(dir, "link"));
    expect(again).toBe(first);
    expect(first.id).toBe(workspaceId(folder));
    expect(log).toEqual(["open project"]);
    expect(workspaces.all()).toHaveLength(1);
  });

  it("gives each folder its own id and token", () => {
    mkdirSync(path.join(dir, "a"));
    mkdirSync(path.join(dir, "b"));
    const a = workspaces.add(path.join(dir, "a"));
    const b = workspaces.add(path.join(dir, "b"));
    expect(a.id).not.toBe(b.id);
    expect(a.token).not.toBe(b.token);
    expect(workspaces.allows(a.id, a.token)).toBe(true);
    expect(workspaces.allows(a.id, b.token)).toBe(false);
  });

  it("closes once no tab is left, after the grace, and not while one is on it", async () => {
    mkdirSync(path.join(dir, "a"));
    const a = workspaces.add(path.join(dir, "a"));
    const tab = workspaces.attach(a.id);
    await sleep(200);
    expect(workspaces.get(a.id)).toBeDefined();
    tab();
    // A reload: the tab is back within the grace
    await sleep(50);
    const reloaded = workspaces.attach(a.id);
    await sleep(200);
    expect(workspaces.get(a.id)).toBeDefined();
    reloaded();
    await sleep(200);
    expect(workspaces.get(a.id)).toBeUndefined();
    expect(log).toEqual(["open a", "close a"]);
    // Its token opens nothing now
    expect(workspaces.allows(a.id, a.token)).toBe(false);
  });

  it("closes one no tab ever came to", async () => {
    mkdirSync(path.join(dir, "a"));
    const a = workspaces.add(path.join(dir, "a"));
    await sleep(200);
    expect(workspaces.get(a.id)).toBeUndefined();
  });

  it("opens a folder again after it closed, with a new token", async () => {
    mkdirSync(path.join(dir, "a"));
    const a = workspaces.add(path.join(dir, "a"));
    await workspaces.close(a.id);
    const again = workspaces.add(path.join(dir, "a"));
    expect(again.id).toBe(a.id);
    expect(again.token).not.toBe(a.token);
    expect(log).toEqual(["open a", "close a", "open a"]);
  });
});
