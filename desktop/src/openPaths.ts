/**
 * openPaths.ts — Paths the app is asked to open: from the command line
 * (`folio notes/`, `Folio.exe guide.md`), a second launch, Finder's Open
 * With / double-click (macOS open-file), or a drop onto the window.
 */

import { existsSync, promises as fs } from "node:fs";
import path from "node:path";

const MARKDOWN_EXTENSIONS = new Set([".md", ".markdown"]);

export type PathKind = "folder" | "markdown" | "other" | "missing";

/**
 * File and folder arguments from a command line, resolved against `cwd`.
 * Skips the executable (and, when not packaged, the app path in
 * `electron .`) and every switch, including Chromium's and macOS's -psn_….
 */
export function pathsFromArgv(argv: readonly string[], cwd: string, isPackaged: boolean): string[] {
  return argv
    .slice(isPackaged ? 1 : 2)
    .filter((arg) => arg !== "" && !arg.startsWith("-"))
    .map((arg) => path.resolve(cwd, arg));
}

export async function classifyPath(target: string): Promise<PathKind> {
  try {
    const stat = await fs.stat(target);
    if (stat.isDirectory()) return "folder";
    if (stat.isFile() && MARKDOWN_EXTENSIONS.has(path.extname(target).toLowerCase())) return "markdown";
    return "other";
  } catch {
    return "missing";
  }
}

/**
 * The absolute path of the folder at `location` ("docs/api", "/"-separated)
 * in `workspace`, or null when it isn't a folder inside it — including by
 * "..", an absolute path or a symlink pointing out.
 */
export async function folderInWorkspace(workspace: string, location: string): Promise<string | null> {
  const folder = path.resolve(workspace, ...location.split("/"));
  if (!folder.startsWith(path.resolve(workspace) + path.sep)) return null;
  try {
    const [realFolder, realWorkspace] = await Promise.all([fs.realpath(folder), fs.realpath(workspace)]);
    if (!realFolder.startsWith(realWorkspace + path.sep)) return null;
    return (await fs.stat(realFolder)).isDirectory() ? folder : null;
  } catch {
    return null;
  }
}

/**
 * The absolute path of the regular file at `location` ("src/board.ts") in
 * `workspace`, or null when there isn't one inside it: an absolute path,
 * ".." and a symlink pointing out are refused. The location comes from a
 * message or a document, which are untrusted.
 */
export async function fileInWorkspace(workspace: string, location: string): Promise<string | null> {
  if (location.split("/").some((part) => part === "" || part === "." || part === ".." || part.includes("\\") || part.includes("\0"))) return null;
  const file = path.join(workspace, ...location.split("/"));
  if ((await locationInWorkspace(file, workspace)) === null) return null;
  try {
    return (await fs.stat(file)).isFile() ? file : null;
  } catch {
    return null;
  }
}

/**
 * The workspace-relative location ("docs/guide.md") of `file`, or null when
 * it isn't inside `workspace`. Symlinks are resolved on both sides.
 */
export async function locationInWorkspace(file: string, workspace: string): Promise<string | null> {
  try {
    const [realFile, realWorkspace] = await Promise.all([fs.realpath(file), fs.realpath(workspace)]);
    if (!realFile.startsWith(realWorkspace + path.sep)) return null;
    return path.relative(realWorkspace, realFile).split(path.sep).join("/");
  } catch {
    return null;
  }
}

/**
 * The path for a new folder's save dialog: `name` in `parent`, or `name 2`,
 * `name 3`… if it's taken. Given a folder that exists, the macOS save panel
 * opens inside it and names the new one "Untitled".
 */
export function freeName(parent: string, name: string): string {
  for (let n = 1; ; n++) {
    const candidate = path.join(parent, n === 1 ? name : `${name} ${n}`);
    if (!existsSync(candidate)) return candidate;
  }
}
