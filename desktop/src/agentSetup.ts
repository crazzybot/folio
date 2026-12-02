/**
 * agentSetup.ts — What a new user still has to do before a review loop in
 * Claude Code: install the Folio plugin, and (optional) allow the background
 * wait's command (background-wait.md, "First run"). Folio reads Claude
 * Code's files to tick each step, and never writes them.
 */

import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * The plugin's two commands, to paste in the session one at a time (also in
 * Settings → Coding agents): Claude Code runs only the first line of a paste.
 */
export const MARKETPLACE_COMMAND = "/plugin marketplace add crazzybot/folio";
export const PLUGIN_INSTALL_COMMAND = "/plugin install folio@folio";

/** The rule that lets the background wait run without a prompt each round. */
export const WAIT_PERMISSION_RULE = "Bash(~/.folio/bin/folio-wait *)";

/** The Folio plugin as Claude Code names it: plugin@marketplace. */
const PLUGIN_ID = "folio@folio";

/** The steps of setup Folio can see from Claude Code's files. */
export interface ClaudeFiles {
  /** The Folio plugin is installed for the session's folder. */
  plugin: boolean;
  /** `~/.claude/settings.json` allows the background wait's command. */
  waitAllowed: boolean;
}

/** Claude Code's own folder: CLAUDE_CONFIG_DIR when the user moved it, else ~/.claude. */
export function claudeConfigDir(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  const dir = env["CLAUDE_CONFIG_DIR"];
  return dir !== undefined && dir !== "" ? dir : path.join(home, ".claude");
}

/**
 * Whether installed_plugins.json lists the Folio plugin for `folder`: for
 * the user, or for a project that holds the folder.
 */
export function pluginInstalled(json: unknown, folder: string | null): boolean {
  if (!isRecord(json) || !isRecord(json["plugins"])) return false;
  const installs = json["plugins"][PLUGIN_ID];
  if (!Array.isArray(installs)) return false;
  return installs.some((install) => {
    if (!isRecord(install)) return false;
    const project = install["projectPath"];
    if (install["scope"] === "user" || typeof project !== "string") return true;
    if (folder === null) return false;
    const relative = path.relative(project, folder);
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  });
}

/**
 * Whether settings.json allows the wait's command: the rule, its older
 * `:*` form, or the launcher's full path.
 */
export function waitAllowed(json: unknown, home: string = os.homedir()): boolean {
  if (!isRecord(json) || !isRecord(json["permissions"])) return false;
  const allow = json["permissions"]["allow"];
  if (!Array.isArray(allow)) return false;
  const launchers = ["~/.folio/bin/folio-wait", path.join(home, ".folio", "bin", "folio-wait")];
  const rules = new Set(["Bash", "Bash(*)", ...launchers.flatMap((l) => [`Bash(${l} *)`, `Bash(${l}:*)`])]);
  return allow.some((rule) => typeof rule === "string" && rules.has(rule.trim()));
}

/** Read the two files; a missing or unreadable one ticks nothing. */
export async function readClaudeFiles(folder: string | null, configDir: string = claudeConfigDir()): Promise<ClaudeFiles> {
  const [plugins, settings] = await Promise.all([
    readJson(path.join(configDir, "plugins", "installed_plugins.json")),
    readJson(path.join(configDir, "settings.json")),
  ]);
  return { plugin: pluginInstalled(plugins, folder), waitAllowed: waitAllowed(settings) };
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as unknown;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
