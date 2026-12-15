import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { claudeConfigDir, hasConversation, pluginInstalled, pluginInstalledNow, readClaudeFiles, waitAllowed } from "../src/agentSetup";
import { setupDone } from "../src/agentPanel";

// agentPanel imports Electron, whose module fetches the app's binary when
// it's missing (CI's Linux runner); these tests use none of it
vi.mock("electron", () => ({}));

const install = (extra: Record<string, unknown>) => ({ version: 2, plugins: { "folio@folio": [{ version: "0.5.0", ...extra }] } });

describe("pluginInstalled", () => {
  it("finds the plugin installed for the user", () => {
    expect(pluginInstalled(install({ scope: "user" }), "/work/app")).toBe(true);
  });

  it("finds a project's install only inside that project", () => {
    const json = install({ scope: "project", projectPath: "/work/app" });
    expect(pluginInstalled(json, "/work/app")).toBe(true);
    expect(pluginInstalled(json, "/work/app/docs")).toBe(true);
    expect(pluginInstalled(json, "/work/other")).toBe(false);
    expect(pluginInstalled(json, null)).toBe(false);
  });

  it("is false without the plugin or for a file it can't read", () => {
    expect(pluginInstalled({ plugins: { "other@folio": [{ scope: "user" }] } }, "/w")).toBe(false);
    expect(pluginInstalled(null, "/w")).toBe(false);
    expect(pluginInstalled({ plugins: [] }, "/w")).toBe(false);
  });
});

describe("waitAllowed", () => {
  const settings = (allow: unknown) => ({ permissions: { allow } });

  it("finds the rule and its other forms", () => {
    expect(waitAllowed(settings(["Bash(~/.folio/bin/folio-wait *)"]), "/home/u")).toBe(true);
    expect(waitAllowed(settings(["Bash(~/.folio/bin/folio-wait:*)"]), "/home/u")).toBe(true);
    expect(waitAllowed(settings(["Bash(/home/u/.folio/bin/folio-wait *)"]), "/home/u")).toBe(true);
    expect(waitAllowed(settings(["Bash"]), "/home/u")).toBe(true);
  });

  it("is false for other rules or none", () => {
    expect(waitAllowed(settings(["Bash(npm test)"]), "/home/u")).toBe(false);
    expect(waitAllowed(settings("Bash"), "/home/u")).toBe(false);
    expect(waitAllowed({}, "/home/u")).toBe(false);
  });
});

describe("readClaudeFiles", () => {
  it("reads both files from Claude Code's folder", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "folio-claude-"));
    mkdirSync(path.join(dir, "plugins"));
    writeFileSync(path.join(dir, "plugins", "installed_plugins.json"), JSON.stringify(install({ scope: "user" })));
    expect(await readClaudeFiles("/w", dir)).toEqual({ plugin: true, waitAllowed: false });
    writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ permissions: { allow: ["Bash(~/.folio/bin/folio-wait *)"] } }));
    expect(await readClaudeFiles("/w", dir)).toEqual({ plugin: true, waitAllowed: true });
  });

  it("ticks nothing when the folder is missing", async () => {
    expect(await readClaudeFiles("/w", path.join(os.tmpdir(), "folio-no-such-dir"))).toEqual({ plugin: false, waitAllowed: false });
  });
});

describe("pluginInstalledNow", () => {
  it("reads installed_plugins.json at once, and is false without it", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "folio-claude-"));
    expect(pluginInstalledNow("/work/repo", dir)).toBe(false);
    mkdirSync(path.join(dir, "plugins"));
    writeFileSync(path.join(dir, "plugins", "installed_plugins.json"), JSON.stringify({ plugins: { "folio@folio": [{ scope: "user" }] } }));
    expect(pluginInstalledNow("/work/repo", dir)).toBe(true);
  });
});

describe("hasConversation", () => {
  it("finds the conversation's transcript in any project folder", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "folio-claude-"));
    mkdirSync(path.join(dir, "projects", "-work-repo"), { recursive: true });
    writeFileSync(path.join(dir, "projects", "-work-repo", "abc.jsonl"), "{}\n");
    expect(await hasConversation("abc", dir)).toBe(true);
    expect(await hasConversation("def", dir)).toBe(false);
    expect(await hasConversation("abc", path.join(dir, "missing"))).toBe(false);
  });
});

describe("claudeConfigDir", () => {
  it("follows CLAUDE_CONFIG_DIR", () => {
    expect(claudeConfigDir({ CLAUDE_CONFIG_DIR: "/cfg" }, "/home/u")).toBe("/cfg");
    expect(claudeConfigDir({}, "/home/u")).toBe(path.join("/home/u", ".claude"));
  });
});

describe("setupDone", () => {
  it("needs Claude Code and the plugin in the running session, not the rule", () => {
    expect(setupDone({ claude: true, plugin: true, waitAllowed: false, restart: false })).toBe(true);
    expect(setupDone({ claude: true, plugin: true, waitAllowed: true, restart: true })).toBe(false);
    expect(setupDone({ claude: false, plugin: true, waitAllowed: true, restart: false })).toBe(false);
    expect(setupDone({ claude: true, plugin: false, waitAllowed: true, restart: false })).toBe(false);
  });
});
