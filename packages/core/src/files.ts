/**
 * files.ts — The workspace's folders and files, for the Files tab
 * (docs/design/all-files.md): a folder's entries, a file's text, and files
 * by name. Read-only, and apart from the document scan (scanner.ts), which
 * reads each document: here only names are read, a folder at a time.
 *
 * The skipped folders and scan depth apply as they do to documents. A path
 * comes from a page: it's checked, and the real file (symlinks resolved)
 * must lie inside the workspace and outside skipped folders.
 */

import { promises as fs } from "node:fs";
import type { Dirent } from "node:fs";
import path from "node:path";
import { isTemporary, isTemporaryIfIgnored, MAX_FOUND, MAX_TEXT_BYTES, mayHoldSecrets } from "./fileTypes";
import type { FileContent, FileEntry, FileMatches } from "./fileTypes";
import { ignoredNames } from "./git";
import { IMAGE_TYPES } from "./imageTypes";
import type { ScanOptions } from "./scanner";

export type { FileContent, FileEntry, FileMatches } from "./fileTypes";

// A zero byte this early means it isn't text
const SNIFF_BYTES = 8 * 1024;
// Entries looked at for one search, so a huge folder can't hold the server
const MAX_VISITED = 200_000;

const compareNames = new Intl.Collator("en", { numeric: true, sensitivity: "base" }).compare;

interface Place {
  /** The path as named: what's listed keeps this name. */
  file: string;
  /** With symlinks resolved, relative to the real workspace. */
  parts: string[];
}

/** Where workspace-relative `location` ("" is the workspace) really is, or null when it may not be read. */
async function placeOf(workspace: string, location: string, options: ScanOptions): Promise<Place | null> {
  const parts = location === "" ? [] : location.split("/");
  if (parts.some((part) => part === "" || part === "." || part === ".." || part.includes("\\") || part.includes("\0"))) return null;
  const file = path.join(workspace, ...parts);
  try {
    const [realWorkspace, target] = await Promise.all([fs.realpath(workspace), fs.realpath(file)]);
    if (target !== realWorkspace && !target.startsWith(realWorkspace + path.sep)) return null;
    const real = path.relative(realWorkspace, target).split(path.sep).filter(Boolean);
    // Both as named and as resolved: a link may lead into a skipped folder
    if ([...parts, ...real].some((part) => options.skipDirs?.has(part))) return null;
    return { file, parts: real };
  } catch {
    return null;
  }
}

const tooDeep = (folders: number, { maxDepth = null }: ScanOptions): boolean => maxDepth !== null && folders > maxDepth;

/** A folder's entries that may be listed: folders, files, and links to files inside the workspace. */
async function readEntries(workspace: string, folder: string, options: ScanOptions): Promise<FileEntry[]> {
  const depth = folder === "" ? 0 : folder.split("/").length;
  const entries: Dirent[] = await fs.readdir(path.join(workspace, folder), { withFileTypes: true });
  const listed = await Promise.all(
    entries.map(async (entry): Promise<FileEntry | null> => {
      const { name } = entry;
      const location = folder === "" ? name : `${folder}/${name}`;
      if (entry.isDirectory()) {
        if (options.skipDirs?.has(name) || isTemporary(name, true) || tooDeep(depth + 1, options)) return null;
        return { name, location, kind: "folder" };
      }
      if (isTemporary(name, false)) return null;
      if (entry.isSymbolicLink()) {
        // Never into a linked folder, as in the scan: links can go round in circles
        const place = await placeOf(workspace, location, options);
        if (place === null || !(await fs.stat(place.file).catch(() => null))?.isFile()) return null;
      } else if (!entry.isFile()) return null;
      return { name, location, kind: "file" };
    }),
  );
  return listed.filter((entry) => entry !== null);
}

/** The entries of workspace-relative `folder` ("" is the workspace): folders first, then files, by name. */
export async function listFolder(workspace: string, folder: string, options: ScanOptions = {}): Promise<FileEntry[]> {
  const place = await placeOf(workspace, folder, options);
  if (place === null || tooDeep(folder === "" ? 0 : folder.split("/").length, options)) throw new Error("Folder not found");
  let entries: FileEntry[];
  try {
    entries = await readEntries(workspace, folder, options);
  } catch {
    throw new Error("Folder not found");
  }
  const ignored = await ignoredNames(place.file, entries.map((entry) => entry.name));
  return entries
    .filter((entry) => !(ignored.has(entry.name) && isTemporaryIfIgnored(entry.name, entry.kind === "folder")))
    .map((entry): FileEntry => (ignored.has(entry.name) ? { ...entry, ignored: true } : entry))
    .sort((a, b) => (a.kind === b.kind ? compareNames(a.name, b.name) : a.kind === "folder" ? -1 : 1));
}

/**
 * What to show of the file at `location`: its text, or what kind of file it
 * is. A file that may hold secrets gives its content only with `showSecret`,
 * so none is shown by accident.
 */
export async function readTextFile(
  workspace: string,
  location: string,
  { showSecret = false, ...options }: ScanOptions & { showSecret?: boolean } = {},
): Promise<FileContent> {
  const place = location === "" ? null : await placeOf(workspace, location, options);
  if (place === null || tooDeep(location.split("/").length - 1, options)) throw new Error("File not found");
  let handle: fs.FileHandle;
  try {
    // Asked first: opening a pipe would wait for a writer
    if (!(await fs.stat(place.file)).isFile()) throw new Error("Not a file");
    handle = await fs.open(place.file, "r");
  } catch {
    throw new Error("File not found");
  }
  try {
    const stat = await handle.stat();
    const file = { location, size: stat.size, modified: new Date(stat.mtimeMs).toISOString() };
    const names = [path.basename(location), place.parts[place.parts.length - 1] ?? ""];
    if (!showSecret && names.some(mayHoldSecrets)) return { ...file, kind: "secret" };
    if (path.extname(location).toLowerCase() in IMAGE_TYPES) return { ...file, kind: "image" };
    const head = Buffer.alloc(SNIFF_BYTES);
    const { bytesRead } = await handle.read(head, 0, SNIFF_BYTES, 0);
    if (head.subarray(0, bytesRead).includes(0)) return { ...file, kind: "binary" };
    if (stat.size > MAX_TEXT_BYTES) return { ...file, kind: "large" };
    const bytes = Buffer.alloc(stat.size);
    let length = 0;
    while (length < bytes.length) {
      const read = await handle.read(bytes, length, bytes.length - length, length);
      if (read.bytesRead === 0) break;
      length += read.bytesRead;
    }
    return { ...file, kind: "text", text: bytes.subarray(0, length).toString("utf8") };
  } finally {
    await handle.close();
  }
}

/** How well a file matches: its name starts with the query, has it, or only its path does. */
function rank(entry: FileEntry, query: string): number {
  const name = entry.name.toLowerCase();
  return name.startsWith(query) ? 0 : name.includes(query) ? 1 : 2;
}

/**
 * Files under `folder` ("" is the workspace) whose path holds every word of
 * `query`, ignoring case: the best matches first, MAX_FOUND at most.
 */
export async function findFiles(workspace: string, query: string, folder = "", options: ScanOptions = {}): Promise<FileMatches> {
  const needle = query.trim().toLowerCase();
  const words = needle.split(/\s+/).filter(Boolean);
  if (words.length === 0) return { files: [], more: false };
  if ((await placeOf(workspace, folder, options)) === null) throw new Error("Folder not found");

  const found: FileEntry[] = [];
  let visited = 0;
  const pending = [folder];
  // The nearest folders first, so what the limit leaves out is the deepest
  for (let next = pending.shift(); next !== undefined && visited < MAX_VISITED; next = pending.shift()) {
    const entries = await readEntries(workspace, next, options).catch(() => []);
    visited += entries.length;
    // git is asked only about what it decides, to run once for few folders
    const doubtful = entries.filter((entry) => isTemporaryIfIgnored(entry.name, entry.kind === "folder"));
    const ignored = doubtful.length === 0 ? new Set<string>() : await ignoredNames(path.join(workspace, next), doubtful.map((entry) => entry.name));
    for (const entry of entries) {
      if (ignored.has(entry.name)) continue;
      if (entry.kind === "folder") pending.push(entry.location);
      else if (words.every((word) => entry.location.toLowerCase().includes(word))) found.push(entry);
    }
  }
  found.sort((a, b) => rank(a, needle) - rank(b, needle) || compareNames(a.location, b.location));
  const files = found.slice(0, MAX_FOUND);
  const ignored = await ignoredNames(workspace, files.map((entry) => entry.location));
  return {
    files: files.map((entry): FileEntry => (ignored.has(entry.location) ? { ...entry, ignored: true } : entry)),
    more: found.length > files.length || pending.length > 0,
  };
}
