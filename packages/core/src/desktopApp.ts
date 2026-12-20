/**
 * desktopApp.ts — Where the desktop app is installed, for `/folio:open`
 * (docs/design/folio-server.md): the app writes ~/.folio/desktop.json each
 * time it starts (desktop/src/main.ts), and the MCP server opens a
 * workspace in it, as the `folio` command does, rather than in a browser
 * tab. A file whose app is gone counts as no app.
 */

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

const VERSION = 1;

export interface DesktopApp {
  version: number;
  /** The app's executable. */
  executable: string;
  /** On macOS, its .app bundle, which `open -a` opens; null elsewhere. */
  bundle: string | null;
  /** The app's version, e.g. "0.22.0". */
  appVersion: string;
  /** When it last started (ISO 8601). */
  started: string;
}

export function desktopAppFile(dataDir: string): string {
  return path.join(dataDir, "desktop.json");
}

/** Record the running app (written whole, so a reader never sees half of it). */
export function writeDesktopApp(dataDir: string, app: Omit<DesktopApp, "version">): void {
  const file = desktopAppFile(dataDir);
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify({ version: VERSION, ...app }, null, 2) + "\n");
  renameSync(`${file}.tmp`, file);
}

/** The installed app, or null: no file, an unreadable one, or its app is gone. */
export function readDesktopApp(dataDir: string, exists: (p: string) => boolean = existsSync): DesktopApp | null {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(desktopAppFile(dataDir), "utf8"));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v["version"] !== VERSION || typeof v["executable"] !== "string" || typeof v["appVersion"] !== "string") return null;
  const bundle = typeof v["bundle"] === "string" ? v["bundle"] : null;
  if (!exists(bundle ?? v["executable"])) return null;
  return {
    version: VERSION,
    executable: v["executable"],
    bundle,
    appVersion: v["appVersion"],
    started: typeof v["started"] === "string" ? v["started"] : "",
  };
}

/** The command that opens `folder` in the app: `open -a` on macOS, which reaches a running app too; else its executable. */
export function openCommand(app: DesktopApp, folder: string, platform: NodeJS.Platform = process.platform): { command: string; args: string[] } {
  if (platform === "darwin" && app.bundle !== null) return { command: "open", args: ["-a", app.bundle, folder] };
  return { command: app.executable, args: [folder] };
}

/** Open `folder` in the app, detached: resolves once it's started, or rejects when it can't be. */
export function openInDesktopApp(app: DesktopApp, folder: string): Promise<void> {
  const { command, args } = openCommand(app, folder);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}
