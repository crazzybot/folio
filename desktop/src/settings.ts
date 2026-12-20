/**
 * settings.ts — The user's preferences, as JSON in two files:
 *
 * - the shared ones (skipped folders, depth, frameworks, the review notes'
 *   opening line, theme, editor) in the data folder's settings.json, which
 *   the MCP server and the Folio server read too (packages/core/src/settings.ts);
 * - the app's own (the workspace, the agent panel's review loop) in its
 *   userData directory. Older MCP servers read the shared keys there, so
 *   they're written there too.
 *
 * Users edit the shared file directly (File → Settings…, like VS Code's
 * settings.json); changes to either are picked up while the app runs.
 */

import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { defaultDataDir } from "../../packages/core/src/marks";
import {
  DEFAULT_SKIP_DIRS,
  frameworksSetting,
  isTheme,
  maxDepthSetting,
  readSharedSettings,
  reviewIntroOnSetting,
  reviewIntroTextSetting,
  sharedSettingsPath,
  skipDirsSetting,
  writeSharedSettings,
} from "../../packages/core/src/settings";
import type { Theme } from "../../packages/core/src/settings";

export { isTheme };
export type { Theme };

export interface Settings {
  /** Folder whose markdown files are listed; null until the user picks one. */
  workspace: string | null;
  /** Folder names skipped during scanning, wherever they appear. */
  skipDirs: string[];
  /** Folder levels below the workspace to scan ("docs/guide.md" is depth 1); null = unlimited. */
  maxDepth: number | null;
  /** Read spec-kit and OpenSpec layouts as features and changes (framework-presets.md). */
  frameworks: boolean;
  /** Light or dark appearance; "system" follows the OS setting. */
  theme: Theme;
  /**
   * File → Open in Editor: an app name on macOS ("Visual Studio Code"), a
   * command elsewhere ("code"); null picks one (see editor.ts).
   */
  editor: string | null;
  /** Whether review notes start with instructions for the agent: copied, and fetched by the MCP server. */
  reviewIntroOn: boolean;
  /** Their wording; "" for the default. {documents} is the file name or "3 documents". */
  reviewIntro: string;
  /** The agent panel's Claude Code sessions start in the review loop (start-review-loop.md). */
  agentPanelReviewLoop: boolean;
}

// Shared with the MCP server, which scans the same folders
export { DEFAULT_SKIP_DIRS };

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  workspace: null,
  skipDirs: [...DEFAULT_SKIP_DIRS],
  maxDepth: null,
  frameworks: true,
  theme: "system",
  editor: null,
  reviewIntroOn: true,
  reviewIntro: "",
  agentPanelReviewLoop: false,
};

/** The app's own settings file, in userData. */
export function settingsPath(): string {
  return path.join(app.getPath("userData"), "settings.json");
}

/** The shared settings' file, which File → Settings… opens. */
export function sharedPath(dataDir = defaultDataDir()): string {
  return sharedSettingsPath(dataDir);
}

/** Validate each field, falling back to its default when missing or malformed. */
export function normalizeSettings(raw: Partial<Record<keyof Settings, unknown>>): Settings {
  const workspace = typeof raw.workspace === "string" ? raw.workspace : null;
  const skipDirs = skipDirsSetting(raw.skipDirs);
  const maxDepth = maxDepthSetting(raw.maxDepth);
  const theme = isTheme(raw.theme) ? raw.theme : DEFAULT_SETTINGS.theme;
  const editor = typeof raw.editor === "string" && raw.editor.trim() !== "" ? raw.editor.trim() : null;
  return {
    // Forget a workspace that has been deleted or moved since the last run
    workspace: workspace !== null && fs.existsSync(workspace) ? workspace : null,
    skipDirs,
    maxDepth,
    frameworks: frameworksSetting(raw.frameworks),
    theme,
    editor,
    reviewIntroOn: reviewIntroOnSetting(raw.reviewIntroOn),
    reviewIntro: reviewIntroTextSetting(raw.reviewIntro),
    // Off unless the user turned it on: Folio then sends the loop's command with each new session
    agentPanelReviewLoop: raw.agentPanelReviewLoop === true,
  };
}

/** The app's own file as saved: {} when it's missing, null when it isn't valid JSON (mid-edit). */
function readOwnFile(): Record<string, unknown> | null {
  let text: string;
  try {
    text = fs.readFileSync(settingsPath(), "utf8");
  } catch {
    return {};
  }
  try {
    const raw: unknown = JSON.parse(text);
    return raw === null || typeof raw !== "object" || Array.isArray(raw) ? {} : (raw as Record<string, unknown>);
  } catch {
    return null;
  }
}

/**
 * The settings on disk: the app's own, with the shared file's keys over
 * them (copied there from the app's file the first time). Null while
 * either file isn't valid JSON.
 */
function readSettingsFile(dataDir = defaultDataDir()): Settings | null {
  const own = readOwnFile();
  const shared = readSharedSettings(dataDir, settingsPath());
  if (own === null || shared === null) return null;
  return normalizeSettings({ ...own, ...shared } as Partial<Record<keyof Settings, unknown>>);
}

export function loadSettings(dataDir = defaultDataDir()): Settings {
  return readSettingsFile(dataDir) ?? { ...DEFAULT_SETTINGS, skipDirs: [...DEFAULT_SETTINGS.skipDirs] };
}

/** Save both files: the shared keys in the data folder, everything in the app's (for older MCP servers). */
export function saveSettings(settings: Settings, dataDir = defaultDataDir()): void {
  writeSharedSettings(dataDir, { ...settings }, settingsPath());
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2) + "\n");
}

/**
 * Call `onChange` with the new settings whenever either settings.json is
 * saved, by the user, or by a browser tab through the Folio server.
 * Unparseable intermediate states (mid-edit) are ignored rather than
 * resetting everything to defaults.
 */
export function watchSettings(onChange: (settings: Settings) => void, dataDir = defaultDataDir()): void {
  let timer: NodeJS.Timeout | undefined;
  for (const file of [settingsPath(), sharedPath(dataDir)]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // Watch the folder, not the file: editors often save by replacing the file
    fs.watch(path.dirname(file), (_event, filename) => {
      if (filename !== path.basename(file)) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const next = readSettingsFile(dataDir);
        if (next !== null) onChange(next);
      }, 200);
    });
  }
}
