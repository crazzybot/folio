/**
 * files.ts — Opens a file a document links to ([report](report.pdf)) in the
 * system's default app, if it's one of the kinds a link may open
 * (packages/core/src/linkedFileTypes.ts: never HTML, SVG, scripts,
 * executables, launchers or archives).
 */

import { shell } from "electron";
import { promises as fs } from "node:fs";
import path from "node:path";
import { LINKED_FILE_EXTENSIONS } from "../../packages/core/src/linkedFileTypes";

export type OpenFileResult = "opened" | "not-allowed" | "not-found" | "failed";

/**
 * Open the file at workspace-relative `location` in its default app, if it's
 * an allowed type inside the workspace and outside skipped folders.
 */
export async function openLinkedFile(
  workspace: string | null,
  location: string,
  skipDirs: ReadonlySet<string>,
): Promise<OpenFileResult> {
  const parts = location.split("/");
  if (workspace === null || parts.some((p) => p === "" || p === "." || p === ".." || p.includes("\\"))) return "not-found";
  if (!LINKED_FILE_EXTENSIONS.has(path.extname(location).toLowerCase())) return "not-allowed";
  if (parts.slice(0, -1).some((part) => skipDirs.has(part))) return "not-found";

  let target: string;
  try {
    const [realWorkspace, realFile] = await Promise.all([fs.realpath(workspace), fs.realpath(path.join(workspace, ...parts))]);
    if (!realFile.startsWith(realWorkspace + path.sep) || !(await fs.stat(realFile)).isFile()) return "not-found";
    target = realFile;
  } catch {
    return "not-found";
  }
  // The resolved file must still be an allowed type (a symlink can rename it)
  if (!LINKED_FILE_EXTENSIONS.has(path.extname(target).toLowerCase())) return "not-allowed";
  return (await shell.openPath(target)) === "" ? "opened" : "failed";
}
