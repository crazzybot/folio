/**
 * settings.ts — The user's settings that more than the desktop app reads:
 * which folders a scan skips and how deep it goes, the opening line of
 * review notes, the theme and the editor. They're kept in the data folder,
 * `~/.folio/settings.json`, so the desktop app, the MCP server and the Folio
 * server's browser tabs agree; the desktop keeps its own (the last
 * workspace, the agent panel's review loop) in Electron's folder.
 *
 * Before the data folder had them, the desktop's settings.json did: the
 * first reader without the shared file copies them from there.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Folders never worth scanning: version control, dependencies, virtualenvs,
 * caches and tool data — large, and full of other projects' READMEs. Not
 * dist / build / vendor / target: some projects keep real documentation
 * there.
 */
export const DEFAULT_SKIP_DIRS: readonly string[] = [
  ".git",
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  ".cache",
  ".local",
  ".tox",
  ".nox",
  ".mypy_cache",
  ".pytest_cache",
  ".ruff_cache",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".yarn",
  "bower_components",
  ".terraform",
  "Pods",
  ".gradle",
];

// The default before the list above. A saved list equal to it was never
// customised, so it's upgraded to the current default.
const PREVIOUS_DEFAULT_SKIP_DIRS = [".git", "node_modules", ".venv", "__pycache__", ".cache"];

function isPreviousDefault(names: readonly string[]): boolean {
  return names.length === PREVIOUS_DEFAULT_SKIP_DIRS.length && PREVIOUS_DEFAULT_SKIP_DIRS.every((n) => names.includes(n));
}

/** A saved `skipDirs`, or the default when it's missing, malformed or the previous default. */
export function skipDirsSetting(raw: unknown): string[] {
  const saved =
    Array.isArray(raw) && raw.every((name) => typeof name === "string")
      ? (raw as string[]).map((name) => name.trim()).filter(Boolean)
      : null;
  return saved === null || isPreviousDefault(saved) ? [...DEFAULT_SKIP_DIRS] : saved;
}

/** A saved `maxDepth`: a positive integer, else null (unlimited). */
export function maxDepthSetting(raw: unknown): number | null {
  return typeof raw === "number" && Number.isInteger(raw) && raw > 0 ? raw : null;
}

const MAX_REVIEW_INTRO = 2_000;

/** A saved `reviewIntroOn`: whether review notes start with instructions for the agent (default: yes). */
export function reviewIntroOnSetting(raw: unknown): boolean {
  return raw !== false;
}

/** A saved `frameworks`: whether spec-kit and OpenSpec layouts are read (presets.ts); on unless false. */
export function frameworksSetting(raw: unknown): boolean {
  return raw !== false;
}

/** A saved `reviewIntro`: its wording, or "" for the default. */
export function reviewIntroTextSetting(raw: unknown): string {
  return typeof raw === "string" ? raw.slice(0, MAX_REVIEW_INTRO) : "";
}

/**
 * The opening line review notes start with, as the formatter takes it
 * (reviewNotes.ts): the wording, null when turned off, undefined for the
 * default.
 */
export function reviewIntroSetting(settings: Record<string, unknown>): string | null | undefined {
  if (!reviewIntroOnSetting(settings["reviewIntroOn"])) return null;
  const text = reviewIntroTextSetting(settings["reviewIntro"]);
  return text.trim() === "" ? undefined : text;
}

/**
 * The folder Electron gives the app for its data (`app.getPath("userData")`):
 * ~/Library/Application Support/Folio, %APPDATA%\Folio, ~/.config/Folio.
 */
export function appDataDir(appName = "Folio"): string {
  const home = os.homedir();
  switch (process.platform) {
    case "darwin":
      return path.join(home, "Library", "Application Support", appName);
    case "win32":
      return path.join(process.env["APPDATA"] ?? path.join(home, "AppData", "Roaming"), appName);
    default:
      return path.join(process.env["XDG_CONFIG_HOME"] ?? path.join(home, ".config"), appName);
  }
}

/** The app's settings.json as saved, or an empty object if it's missing or unreadable (the app was never run). */
export function readAppSettings(file = path.join(appDataDir(), "settings.json")): Record<string, unknown> {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    return raw !== null && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The settings kept in the data folder, for every process (the rest are the desktop's own). */
export const SHARED_KEYS = ["skipDirs", "maxDepth", "frameworks", "reviewIntroOn", "reviewIntro", "theme", "editor"] as const;
export type SharedKey = (typeof SHARED_KEYS)[number];

export type Theme = "system" | "light" | "dark";
const THEMES: readonly Theme[] = ["system", "light", "dark"];

export function isTheme(value: unknown): value is Theme {
  return THEMES.some((theme) => theme === value);
}

/** The shared settings' file in data folder `dataDir`. */
export function sharedSettingsPath(dataDir: string): string {
  return path.join(dataDir, "settings.json");
}

function sharedOnly(raw: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(SHARED_KEYS.filter((key) => key in raw).map((key) => [key, raw[key]]));
}

/**
 * The shared settings as saved; `{}` without any. Null when the file is
 * there but isn't JSON (half-saved by an editor): the caller keeps what it
 * had. Without the file, the shared keys of the desktop's `appFile` are
 * copied into it once, so its settings carry over.
 */
export function readSharedSettings(dataDir: string, appFile = path.join(appDataDir(), "settings.json")): Record<string, unknown> | null {
  const file = sharedSettingsPath(dataDir);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    const copied = sharedOnly(readAppSettings(appFile));
    try {
      mkdirSync(dataDir, { recursive: true });
      // `wx`: another process copying at the same moment wrote the same, first
      writeFileSync(file, `${JSON.stringify(copied, null, 2)}\n`, { flag: "wx" });
    } catch {
      // There now, or an unwritable data folder: read from the copy next time
    }
    return copied;
  }
  try {
    const raw: unknown = JSON.parse(text);
    return raw !== null && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  } catch {
    return null;
  }
}

/**
 * Change shared settings: `patch`'s shared keys replace the saved ones,
 * the file's other keys kept. Written whole, by temp file and rename.
 */
export function writeSharedSettings(dataDir: string, patch: Record<string, unknown>, appFile?: string): Record<string, unknown> {
  const file = sharedSettingsPath(dataDir);
  const next = { ...(readSharedSettings(dataDir, appFile) ?? {}), ...sharedOnly(patch) };
  const temporary = `${file}.${process.pid}.tmp`;
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`);
  renameSync(temporary, file);
  return next;
}

/**
 * A change to the shared settings from a page, checked as the desktop's
 * settings panel checks it: only the keys it edits, each valid, else
 * refused. Resolves to the patch to write.
 */
export function sharedSettingsPatch(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Expected settings");
  const changes = value as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(changes)) {
    const v = changes[key];
    switch (key) {
      case "skipDirs":
        if (!Array.isArray(v) || !v.every((name) => typeof name === "string")) throw new Error("skipDirs must be a list of folder names");
        patch[key] = skipDirsSetting(v);
        break;
      case "maxDepth":
        if (v !== null && maxDepthSetting(v) === null) throw new Error("maxDepth must be a positive whole number or null");
        patch[key] = v;
        break;
      case "frameworks":
      case "reviewIntroOn":
        if (typeof v !== "boolean") throw new Error(`${key} must be true or false`);
        patch[key] = v;
        break;
      case "reviewIntro":
        if (typeof v !== "string") throw new Error("reviewIntro must be text");
        patch[key] = reviewIntroTextSetting(v);
        break;
      case "theme":
        if (!isTheme(v)) throw new Error("Theme must be system, light or dark");
        patch[key] = v;
        break;
      case "editor":
        if (v !== null && typeof v !== "string") throw new Error("editor must be text or null");
        patch[key] = typeof v === "string" && v.trim() !== "" ? v.trim() : null;
        break;
      default:
        throw new Error(`Not a setting: ${key}`);
    }
  }
  return patch;
}

/** The shared settings, each valid, with its default where it's missing: what a page shows. */
export function sharedSettingsView(raw: Record<string, unknown>): {
  skipDirs: string[];
  maxDepth: number | null;
  frameworks: boolean;
  reviewIntroOn: boolean;
  reviewIntro: string;
  theme: Theme;
  editor: string | null;
  defaultSkipDirs: readonly string[];
} {
  return {
    skipDirs: skipDirsSetting(raw["skipDirs"]),
    maxDepth: maxDepthSetting(raw["maxDepth"]),
    frameworks: frameworksSetting(raw["frameworks"]),
    reviewIntroOn: reviewIntroOnSetting(raw["reviewIntroOn"]),
    reviewIntro: reviewIntroTextSetting(raw["reviewIntro"]),
    theme: isTheme(raw["theme"]) ? raw["theme"] : "system",
    editor: typeof raw["editor"] === "string" && raw["editor"].trim() !== "" ? raw["editor"].trim() : null,
    defaultSkipDirs: DEFAULT_SKIP_DIRS,
  };
}
