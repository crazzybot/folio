/**
 * editor.ts — Opens a document in the user's editor (File → Open in Editor).
 *
 * The "editor" setting picks it:
 *   macOS        an app name, opened with `open -a` ("Visual Studio Code",
 *                "Cursor", "Typora"…); GUI apps don't get the shell's PATH,
 *                so app names are more reliable than commands
 *   Windows/Linux a command on the PATH ("code", "subl", "gedit"…)
 *
 * Without it, macOS uses the first common editor that's installed, else
 * the default text editor; Windows and Linux use the default app for the
 * file type.
 */

import { shell } from "electron";
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { editorCommand } from "../../packages/core/src/editorCommand";

// Checked in order when no editor is set (macOS)
const MAC_EDITORS = [
  "Visual Studio Code",
  "Cursor",
  "Zed",
  "Windsurf",
  "Sublime Text",
  "BBEdit",
  "Nova",
  "Typora",
  "iA Writer",
  "MarkText",
];

let detectedMacEditor: string | null | undefined;

/** The first editor from MAC_EDITORS installed in /Applications or ~/Applications. */
function detectMacEditor(): string | null {
  if (detectedMacEditor === undefined) {
    const dirs = ["/Applications", path.join(os.homedir(), "Applications")];
    detectedMacEditor =
      MAC_EDITORS.find((name) => dirs.some((dir) => existsSync(path.join(dir, `${name}.app`)))) ?? null;
  }
  return detectedMacEditor;
}

/** The editor's name for menus and tooltips, or null for "the default app". */
export function editorName(setting: string | null): string | null {
  if (setting !== null) return setting;
  return process.platform === "darwin" ? detectMacEditor() : null;
}

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(command, args, (error, _stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve();
    });
  });
}

/** Start a command without waiting for it (an editor keeps running). */
function start(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.once("error", (error) => reject(new Error(`Couldn't run "${command}": ${error.message}`)));
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

/**
 * Open `file` in the editor, at `line` (1-based) when the editor can take
 * one (editorCommand.ts); rejects with a message for the user.
 */
export async function openInEditor(file: string, setting: string | null, line?: number): Promise<void> {
  const command = editorCommand(editorName(setting), file, line, {
    platform: process.platform,
    home: os.homedir(),
    exists: existsSync,
    env: { PATH: process.env["PATH"] },
  });
  if (command === null) {
    const error = await shell.openPath(file);
    if (error) throw new Error(error);
  } else if (command.kind === "url") await shell.openExternal(command.url);
  else if (command.kind === "run") await run(command.command, command.args);
  else await start(command.command, command.args);
}
