import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "folio-settings-"));
vi.mock("electron", () => ({ app: { getPath: () => dir } }));

const { DEFAULT_SKIP_DIRS, loadSettings, saveSettings } = await import("../src/settings");

afterAll(() => rmSync(dir, { recursive: true, force: true }));

// The data folder's shared settings: here, never the user's ~/.folio
const dataDir = path.join(dir, "data");

/** Settings saved in the app's file before the shared one existed: copied into it on load. */
const withSaved = (settings: object) => {
  writeFileSync(path.join(dir, "settings.json"), JSON.stringify(settings));
  rmSync(dataDir, { recursive: true, force: true });
  return loadSettings(dataDir);
};

describe("skipDirs", () => {
  it("defaults to the full list without a settings file", () => {
    rmSync(path.join(dir, "settings.json"), { force: true });
    rmSync(dataDir, { recursive: true, force: true });
    expect(loadSettings(dataDir).skipDirs).toEqual(DEFAULT_SKIP_DIRS);
    expect(DEFAULT_SKIP_DIRS).toContain(".local");
  });

  it("upgrades a list left at the previous default, in any order", () => {
    expect(withSaved({ skipDirs: [".cache", ".git", "__pycache__", ".venv", "node_modules"] }).skipDirs).toEqual(DEFAULT_SKIP_DIRS);
  });

  it("keeps a customised list as it is", () => {
    expect(withSaved({ skipDirs: [".git", "node_modules", "dist"] }).skipDirs).toEqual([".git", "node_modules", "dist"]);
    expect(withSaved({ skipDirs: [".git", "node_modules", ".venv", "__pycache__", ".cache", "build"] }).skipDirs).toHaveLength(6);
  });

  it("falls back to the default for a malformed list", () => {
    expect(withSaved({ skipDirs: "nope" }).skipDirs).toEqual(DEFAULT_SKIP_DIRS);
  });
});

describe("agentPanelReviewLoop", () => {
  it("is off unless turned on", () => {
    expect(withSaved({}).agentPanelReviewLoop).toBe(false);
    expect(withSaved({ agentPanelReviewLoop: "yes" }).agentPanelReviewLoop).toBe(false);
    expect(withSaved({ agentPanelReviewLoop: true }).agentPanelReviewLoop).toBe(true);
  });
});

describe("frameworks", () => {
  it("reads spec-kit and OpenSpec layouts unless turned off", () => {
    expect(withSaved({}).frameworks).toBe(true);
    expect(withSaved({ frameworks: "no" }).frameworks).toBe(true);
    expect(withSaved({ frameworks: false }).frameworks).toBe(false);
  });
});

describe("the shared file", () => {
  it("holds the shared keys, which win over the app's file", () => {
    const settings = withSaved({ theme: "dark", workspace: dir });
    saveSettings({ ...settings, theme: "light", editor: "code", agentPanelReviewLoop: true }, dataDir);
    const shared = JSON.parse(readFileSync(path.join(dataDir, "settings.json"), "utf8"));
    expect(shared).toMatchObject({ theme: "light", editor: "code" });
    expect(shared).not.toHaveProperty("workspace");
    expect(shared).not.toHaveProperty("agentPanelReviewLoop");
    // The app's file keeps everything, for MCP servers that read it
    expect(JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8"))).toMatchObject({ theme: "light", workspace: dir, agentPanelReviewLoop: true });
    // A tab changes the shared file: the app reads that
    writeFileSync(path.join(dataDir, "settings.json"), JSON.stringify({ ...shared, theme: "dark" }));
    expect(loadSettings(dataDir)).toMatchObject({ theme: "dark", workspace: dir, agentPanelReviewLoop: true });
  });
});
