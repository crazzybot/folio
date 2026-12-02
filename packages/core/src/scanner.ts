/**
 * scanner.ts — Discovers and catalogues markdown files under the workspace folder.
 *
 * IDs, titles and ordering are fixed by tests/fixtures/expected-scan.json,
 * so deep links (/doc/<id>) keep working from one version to the next.
 */

import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import type { Dirent } from "node:fs";
import path from "node:path";
import { extractHeadings, splitFrontMatter } from "./headings";
import type { Heading } from "./headings";
import { IMAGE_TYPES } from "./imageTypes";
import { extractMeta } from "./metadata";
import type { Metadata } from "./metadata";

export { countTasks, extractHeadings, splitFrontMatter, wikiLinkText } from "./headings";
export type { Heading, TaskCount } from "./headings";
export { extractMeta } from "./metadata";
export type { Metadata } from "./metadata";

// ---------------------------------------------------------------------------
// Data model
// ---------------------------------------------------------------------------

export interface DocumentMeta {
  id: string;
  filename: string;
  location: string; // relative path from workspace root, forward-slash separated
  title: string;
  created: string; // ISO-8601
  headings: Heading[];
  /** Left out when the document has none of its fields. */
  meta?: Metadata;
}

export interface ScanOptions {
  /** Folder **names** pruned from the walk entirely, e.g. "node_modules". */
  skipDirs?: ReadonlySet<string>;
  /** Folder levels below the workspace to scan ("docs/guide.md" is depth 1); unlimited if null. */
  maxDepth?: number | null;
}

export interface DocumentContent {
  id: string;
  content: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const MARKDOWN_EXTENSIONS = new Set([".md", ".markdown"]);
const MAX_ATTACHMENTS = 10000;
// Titles and headings come from the top of the file; don't read huge files whole
const HEAD_SCAN_BYTES = 256 * 1024;


/** SHA-1 of the normalised relative path string; full 40-char hex. */
export function stableId(relativePath: string): string {
  return createHash("sha1").update(relativePath, "utf8").digest("hex");
}

/** The start of the file (up to HEAD_SCAN_BYTES), or null if it can't be read. */
async function readHead(filePath: string): Promise<string | null> {
  try {
    const handle = await fs.open(filePath, "r");
    try {
      const buffer = Buffer.alloc(HEAD_SCAN_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, HEAD_SCAN_BYTES, 0);
      return buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}


/**
 * Return a human-readable title for the file using this priority:
 *   1. Front matter `title:`
 *   2. First heading  (# Title or <h1>Title</h1>, not in a code block)
 *   3. First non-empty line
 *   4. Filename without extension
 */
function extractTitle(text: string | null, stem: string): string {
  if (text === null) return stem;
  const { body, title } = splitFrontMatter(text);
  if (title !== null) return title;

  // As the heading reads: "About [[Note|the note]]" is "About the note"
  const first = extractHeadings(text)[0];
  if (first !== undefined) return first.text;

  for (const line of body.split(/\r\n|\r|\n/)) {
    const stripped = line.trim();
    if (stripped) return stripped;
  }

  return stem;
}

/**
 * Whether a directory entry is a file. Symlinks count only when they point
 * at a file inside the workspace — a shared folder must not be able to
 * surface e.g. `notes.md -> ~/.ssh/id_rsa`.
 */
async function isFileEntry(entry: Dirent, fullPath: string, realWorkspace: string): Promise<boolean> {
  if (entry.isFile()) return true;
  if (!entry.isSymbolicLink()) return false;
  try {
    const target = await fs.realpath(fullPath);
    if (!target.startsWith(realWorkspace + path.sep)) return false;
    return (await fs.stat(target)).isFile();
  } catch {
    return false;
  }
}

/** Build the DocumentMeta record for a file inside `workspace`. */
async function buildMeta(workspace: string, fullPath: string): Promise<DocumentMeta> {
  const location = path.relative(workspace, fullPath).split(path.sep).join("/");
  const [stat, head] = await Promise.all([fs.stat(fullPath), readHead(fullPath)]);
  const meta = head === null ? null : extractMeta(head);
  return {
    id: stableId(location),
    filename: path.basename(fullPath),
    location,
    title: extractTitle(head, path.basename(fullPath, path.extname(fullPath))),
    created: new Date(stat.ctimeMs).toISOString(),
    headings: head === null ? [] : extractHeadings(head),
    ...(meta === null ? {} : { meta }),
  };
}

// ---------------------------------------------------------------------------
// ID index
// Every scan records id -> location, so opening a document is a lookup plus
// one file read instead of a full re-walk of the workspace.
// ---------------------------------------------------------------------------

let indexKey: string | null = null;
let index = new Map<string, string>();

function indexKeyFor(workspace: string, { skipDirs = new Set(), maxDepth = null }: ScanOptions): string {
  return JSON.stringify([workspace, [...skipDirs].sort(), maxDepth]);
}

/**
 * Re-check an indexed path before reading it: the file may have been
 * removed, or a folder on its path swapped for a symlink, since the scan.
 */
async function isServable(
  workspace: string,
  location: string,
  { skipDirs = new Set(), maxDepth = null }: ScanOptions,
): Promise<boolean> {
  const folders = location.split("/").slice(0, -1);
  if (!MARKDOWN_EXTENSIONS.has(path.extname(location).toLowerCase())) return false;
  if (folders.some((part) => skipDirs.has(part))) return false;
  if (maxDepth !== null && folders.length > maxDepth) return false;
  try {
    const [realWorkspace, target] = await Promise.all([
      fs.realpath(workspace),
      fs.realpath(path.join(workspace, location)),
    ]);
    return target.startsWith(realWorkspace + path.sep) && (await fs.stat(target)).isFile();
  } catch {
    return false;
  }
}

async function walk(
  workspace: string,
  realWorkspace: string,
  dir: string,
  depth: number,
  options: Required<ScanOptions>,
  results: DocumentMeta[],
): Promise<void> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);

    // Like os.walk(followlinks=False): never descend into symlinked folders.
    if (entry.isDirectory()) {
      const belowLimit = options.maxDepth === null || depth < options.maxDepth;
      if (belowLimit && !options.skipDirs.has(entry.name)) {
        await walk(workspace, realWorkspace, fullPath, depth + 1, options, results);
      }
      continue;
    }

    if (!MARKDOWN_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
    if (!(await isFileEntry(entry, fullPath, realWorkspace))) continue;

    try {
      results.push(await buildMeta(workspace, fullPath));
    } catch {
      // Skip files we cannot stat
      continue;
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Recursively scan `workspace` for markdown files, sorted by `location`.
 * `options.skipDirs` holds folder **names** pruned from the walk entirely;
 * `options.maxDepth` caps how many folder levels deep the walk goes.
 * Returns an empty list when the workspace does not exist.
 */
export async function scanWorkspace(
  workspace: string,
  options: ScanOptions = {},
): Promise<DocumentMeta[]> {
  let realWorkspace: string;
  try {
    realWorkspace = await fs.realpath(workspace);
  } catch {
    return [];
  }
  const results: DocumentMeta[] = [];
  const resolved: Required<ScanOptions> = {
    skipDirs: options.skipDirs ?? new Set(),
    maxDepth: options.maxDepth ?? null,
  };
  await walk(workspace, realWorkspace, workspace, 0, resolved, results);
  results.sort((a, b) => (a.location < b.location ? -1 : a.location > b.location ? 1 : 0));
  index = new Map(results.map((doc) => [doc.id, doc.location]));
  indexKey = indexKeyFor(workspace, options);
  return results;
}

/**
 * Return the metadata and raw content of the document with `docId`, or null.
 * Uses the index from the last scan; only an unknown id (a file added since,
 * or a cold start) triggers a full rescan.
 */
export async function findDocument(
  workspace: string,
  docId: string,
  options: ScanOptions = {},
): Promise<{ meta: DocumentMeta; content: string } | null> {
  const key = indexKeyFor(workspace, options);
  let location = indexKey === key ? index.get(docId) : undefined;
  if (location === undefined) {
    await scanWorkspace(workspace, options);
    location = index.get(docId);
    if (location === undefined) return null;
  }

  if (!(await isServable(workspace, location, options))) return null;
  const fullPath = path.join(workspace, location);
  try {
    const [meta, content] = await Promise.all([buildMeta(workspace, fullPath), fs.readFile(fullPath, "utf8")]);
    return { meta, content };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Attachments — images in the workspace, for ![[image.png]] embeds, which
// name a file without its folder. Same pruning as the document scan.
// ---------------------------------------------------------------------------

/** Workspace-relative locations of the image files in `workspace`, sorted. */
export async function scanAttachments(workspace: string, options: ScanOptions = {}): Promise<string[]> {
  let realWorkspace: string;
  try {
    realWorkspace = await fs.realpath(workspace);
  } catch {
    return [];
  }
  const skipDirs = options.skipDirs ?? new Set<string>();
  const maxDepth = options.maxDepth ?? null;
  const found: string[] = [];

  async function visit(dir: string, depth: number): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= MAX_ATTACHMENTS) return;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if ((maxDepth === null || depth < maxDepth) && !skipDirs.has(entry.name)) await visit(fullPath, depth + 1);
        continue;
      }
      if (!(path.extname(entry.name).toLowerCase() in IMAGE_TYPES)) continue;
      if (!(await isFileEntry(entry, fullPath, realWorkspace))) continue;
      found.push(path.relative(workspace, fullPath).split(path.sep).join("/"));
    }
  }

  await visit(workspace, 0);
  return found.sort();
}
