/**
 * storedData.ts — What Folio keeps in its data folder, by the folder it
 * belongs to, and what removing some of it takes (Settings → Stored data,
 * docs/design/stored-data.md). It only reads: the desktop app moves the
 * files (desktop/src/storedData.ts).
 *
 * "Not found" never means "deleted" here: a folder may be on a drive that
 * isn't connected, and a document on another branch.
 */

import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import type { Dirent } from "node:fs";
import path from "node:path";
import type { Reply } from "./markTypes";
import { isRecordId, locationKey, parseMarksRecord, storedNote } from "./marks";
import type { MarksRecord } from "./marks";
import { parseReadRecord, versionsOf } from "./reads";
import { parseAgentRecord, parseRequest } from "./requests";
import { UNUSED_DAYS } from "./storedDataTypes";
import type { StoredBlock, StoredCounts, StoredData, StoredPart, StoredRow } from "./storedDataTypes";

export type * from "./storedDataTypes";

const DAY_MS = 24 * 60 * 60_000;
const READ_AT_ONCE = 64;
const REQUEST = /^([0-9a-f-]{8,64})\.json$/i;
const SNAPSHOT = /^([0-9a-f]{40})\.md\.gz$/;
const OTHER = "other";

/** A file as it was read: one whose text differs from this changed since. */
export interface StoredFile {
  /** Relative to the data folder: "marks/<id>.json". */
  name: string;
  sha1: string;
}

/** What's removed together, or kept together when part of it changed. */
export interface StoredItem {
  kind: "marks" | "reads" | "request";
  id: string;
  /** The document; null for a request. */
  path: string | null;
  files: StoredFile[];
  bytes: number;
  /** The versions it points at, by SHA-1: their snapshots may go with it. */
  versions: string[];
  /** The latest time in it, in milliseconds; NaN when there's none. */
  used: number;
  counts: StoredCounts;
}

/** A row, with what a removal takes. */
export interface ScannedRow extends StoredRow {
  items: StoredItem[];
  deletedItems: StoredItem[];
  /** The deleted documents with notes, by their place in the folder. */
  deletedWithNotes: string[];
  /** The folder's keys in workspaces.json. */
  workspaces: string[];
  /** The folder's real path; null for the documents in none. */
  root: string | null;
}

export interface StoredScan extends Omit<StoredData, "rows"> {
  rows: ScannedRow[];
}

export interface StoredContext {
  /** The folder open in the app (its real path), or null. */
  open: string | null;
  /** The agents in a review loop: the folder each works in. */
  agents: readonly { root: string; client: string }[];
  /** As `listMarks`' option: the missing files that are on another branch. */
  onOtherBranches: (files: readonly string[]) => Promise<ReadonlyMap<string, string>>;
  home: string;
  now?: number;
  platform?: NodeJS.Platform;
}

// ---------------------------------------------------------------------------
// Counting
// ---------------------------------------------------------------------------

const NONE: StoredCounts = { notes: 0, unresolved: 0, highlights: 0, bookmarks: 0, read: 0, messages: 0 };

function sum(items: readonly StoredItem[]): StoredCounts {
  const total = { ...NONE };
  for (const { counts } of items) {
    for (const key of Object.keys(total) as (keyof StoredCounts)[]) total[key] += counts[key];
  }
  return total;
}

/** The latest of `times` (ISO 8601), in milliseconds; NaN when there's none. */
function latest(times: readonly unknown[]): number {
  let last = NaN;
  for (const time of times) {
    const ms = typeof time === "string" ? Date.parse(time) : NaN;
    if (!(ms <= last) && !Number.isNaN(ms)) last = ms;
  }
  return last;
}

function marksCounts(record: MarksRecord): StoredCounts {
  const noted = record.highlights.filter((h) => typeof h.note === "string");
  const own = storedNote(record.documentNote);
  const states = [...noted.map((h) => h.state), ...(own === null ? [] : [own.state])];
  return {
    ...NONE,
    notes: states.length,
    unresolved: states.filter((state) => state !== "resolved").length,
    highlights: record.highlights.length - noted.length,
    bookmarks: record.bookmarks.length,
  };
}

function marksUsed(record: MarksRecord): number {
  const own = storedNote(record.documentNote);
  const threads = [...record.highlights, ...(own === null ? [] : [own])];
  const replies = threads.flatMap((t): Reply[] => (Array.isArray(t.replies) ? t.replies : []));
  return latest([
    ...threads.flatMap((t) => [t.created, t.updated, t.seen]),
    ...replies.map((r) => r.at),
    ...record.bookmarks.map((b) => b.created),
    ...(record.rounds ?? []).map((r) => r.at),
  ]);
}

// ---------------------------------------------------------------------------
// Reading the data folder
// ---------------------------------------------------------------------------

export const sha1OfText = (text: string): string => createHash("sha1").update(text, "utf8").digest("hex");

async function list(folder: string): Promise<string[]> {
  return fs.readdir(folder).catch(() => []);
}

/** The text of each of `names` in `folder` that can still be read. */
async function readAll(folder: string, names: readonly string[]): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  for (let i = 0; i < names.length; i += READ_AT_ONCE) {
    await Promise.all(
      names.slice(i, i + READ_AT_ONCE).map(async (name) => {
        const text = await fs.readFile(path.join(folder, name), "utf8").catch(() => null);
        if (text !== null) texts.set(name, text);
      }),
    );
  }
  return texts;
}

/** The size of everything under `folder`. */
async function sizeOf(folder: string): Promise<number> {
  const entries: Dirent[] = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  const sizes = await Promise.all(
    entries.map((entry) => {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) return sizeOf(file);
      return entry.isFile() ? fs.stat(file).then((s) => s.size, () => 0) : 0;
    }),
  );
  return sizes.reduce((a, b) => a + b, 0);
}

/** A request with its agent file: `workspace` is the folder it was sent from. */
interface ScannedRequest extends StoredItem {
  workspace: string;
}

async function readItems(dataDir: string): Promise<{ documents: StoredItem[]; requests: ScannedRequest[]; unreadable: number }> {
  const documents: StoredItem[] = [];
  const requests: ScannedRequest[] = [];
  let unreadable = 0;

  for (const kind of ["marks", "reads"] as const) {
    const folder = path.join(dataDir, kind);
    const names = (await list(folder)).filter((name) => name.endsWith(".json") && isRecordId(name.slice(0, -".json".length)));
    for (const [name, text] of await readAll(folder, names)) {
      const base = {
        kind,
        id: name.slice(0, -".json".length),
        files: [{ name: `${kind}/${name}`, sha1: sha1OfText(text) }],
        bytes: Buffer.byteLength(text),
      };
      if (kind === "marks") {
        const record = parseMarksRecord(text);
        if (record === null) unreadable++;
        else {
          const versions = (record.rounds ?? []).map((r) => r.sha1);
          documents.push({ ...base, path: record.path, versions, used: marksUsed(record), counts: marksCounts(record) });
        }
      } else {
        const record = parseReadRecord(text);
        if (record === null) unreadable++;
        else {
          const read = versionsOf(record);
          const used = latest(read.map((v) => v.at));
          documents.push({ ...base, path: record.path, versions: read.map((v) => v.sha1), used, counts: { ...NONE, read: 1 } });
        }
      }
    }
  }

  const folder = path.join(dataDir, "requests");
  const texts = await readAll(folder, (await list(folder)).filter((name) => name.endsWith(".json")));
  for (const [name, text] of texts) {
    if (!REQUEST.test(name)) continue;
    const record = parseRequest(json(text));
    const agentName = name.replace(/\.json$/i, ".agent.json");
    const agentText = texts.get(agentName);
    const agent = agentText === undefined ? null : parseAgentRecord(json(agentText));
    // The two go together: with one a newer version's, neither can be judged
    if (record === null || (agentText !== undefined && agent === null)) {
      unreadable++;
      continue;
    }
    requests.push({
      kind: "request",
      id: record.id,
      path: null,
      workspace: record.workspace,
      files: [
        { name: `requests/${name}`, sha1: sha1OfText(text) },
        ...(agentText === undefined ? [] : [{ name: `requests/${agentName}`, sha1: sha1OfText(agentText) }]),
      ],
      bytes: Buffer.byteLength(text) + Buffer.byteLength(agentText ?? ""),
      versions: [],
      used: latest([record.at, record.seen, record.committed?.at, agent?.taken, ...(agent?.answers ?? []).map((a) => a.at)]),
      counts: { ...NONE, messages: 1 },
    });
  }
  return { documents, requests, unreadable };
}

function json(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** The folders opened in Folio (reads/workspaces.json), with when each was first. */
async function openedFolders(dataDir: string): Promise<[string, string][]> {
  const value = json(await fs.readFile(path.join(dataDir, "reads", "workspaces.json"), "utf8").catch(() => ""));
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  return Object.entries(value).filter((e): e is [string, string] => path.isAbsolute(e[0]) && typeof e[1] === "string");
}

// ---------------------------------------------------------------------------
// What's still there
// ---------------------------------------------------------------------------

/** Whether nothing is at `p`. An error that doesn't say so (no permission) counts as there. */
async function isGone(p: string): Promise<boolean> {
  try {
    await fs.stat(p);
    return false;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT";
  }
}

/** Where the drive that holds `p` is mounted, when it's one that can be disconnected. */
export function driveOf(p: string, platform: NodeJS.Platform): string | null {
  if (platform === "win32") return path.win32.parse(p).root || null;
  const mounts = platform === "darwin" ? /^\/Volumes\/[^/]+/ : /^\/(?:run\/media\/[^/]+|media\/[^/]+|mnt)\/[^/]+/;
  return mounts.exec(p)?.[0] ?? null;
}

async function folderState(folder: string, platform: NodeJS.Platform): Promise<StoredRow["state"]> {
  if (!(await isGone(folder))) return "found";
  const drive = driveOf(folder, platform);
  if (drive === null || locationKey(drive) === locationKey(folder)) return drive === null ? "not-found" : "no-drive";
  // An empty folder is where a drive was mounted, left behind
  const empty = platform !== "win32" && (await fs.readdir(drive).then((names) => names.length === 0, () => false));
  return empty || (await isGone(drive)) ? "no-drive" : "not-found";
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

/** Whether `inner` is `outer` or inside it. */
export function within(inner: string, outer: string): boolean {
  const [a, b] = [locationKey(inner), locationKey(outer)];
  return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
}

interface Folder {
  path: string;
  workspaces: string[];
  first: string[];
  items: StoredItem[];
}

function blockOf(folder: string, context: StoredContext): StoredBlock | null {
  if (context.open !== null && within(folder, context.open)) {
    return { kind: within(context.open, folder) ? "open" : "inside-open" };
  }
  const agent = context.agents.find((a) => within(a.root, folder) || within(folder, a.root));
  return agent === undefined ? null : { kind: "agent", client: agent.client };
}

/** Everything in `dataDir`, by the folder it belongs to. */
export async function scanStoredData(dataDir: string, context: StoredContext): Promise<StoredScan> {
  const { now = Date.now(), platform = process.platform } = context;
  const { documents, requests, unreadable } = await readItems(dataDir);

  // The folders, by comparable path: opened in Folio, or sent from
  const folders = new Map<string, Folder>();
  const folderAt = (p: string): Folder => {
    const key = locationKey(p);
    const folder = folders.get(key) ?? { path: p, workspaces: [], first: [], items: [] };
    folders.set(key, folder);
    return folder;
  };
  for (const [root, first] of await openedFolders(dataDir)) {
    const folder = folderAt(root);
    folder.workspaces.push(root);
    folder.first.push(first);
  }
  for (const request of requests) folderAt(request.workspace).items.push(request);

  // Each document in the innermost of them
  const others: StoredItem[] = [];
  for (const item of documents) {
    let at = path.dirname(item.path ?? "");
    while (!folders.has(locationKey(at)) && path.dirname(at) !== at) at = path.dirname(at);
    (folders.get(locationKey(at))?.items ?? others).push(item);
  }

  // Deleted: the file is gone, its folder isn't, and no other branch has it
  const states = new Map<Folder, StoredRow["state"]>();
  const gone: { item: StoredItem; file: string }[] = [];
  for (const folder of folders.values()) {
    const state = await folderState(folder.path, platform);
    states.set(folder, state);
    if (state !== "found") continue;
    for (const item of folder.items) {
      if (item.path !== null && (await isGone(item.path))) gone.push({ item, file: item.path });
    }
  }
  const files = [...new Set(gone.map((g) => g.file))];
  // When git can't say, none counts as deleted
  const elsewhere = files.length === 0 ? new Map<string, string>() : await context.onOtherBranches(files).catch(() => null);
  const deleted = new Set(elsewhere === null ? [] : gone.filter((g) => !elsewhere.has(g.file)).map((g) => g.item));

  // A snapshot counts for a row when no other row points at it
  const users = new Map<string, Set<unknown>>();
  const uses = (row: unknown, items: readonly StoredItem[]) => {
    for (const version of items.flatMap((item) => item.versions)) {
      users.set(version, (users.get(version) ?? new Set()).add(row));
    }
  };
  for (const folder of folders.values()) uses(folder, folder.items);
  uses(OTHER, others);
  const snapshotBytes = new Map<unknown, number>();
  for (const name of await list(path.join(dataDir, "snapshots"))) {
    const rows = users.get(SNAPSHOT.exec(name)?.[1] ?? "");
    const [only] = rows ?? [];
    if (rows?.size !== 1) continue;
    const size = await fs.stat(path.join(dataDir, "snapshots", name)).then((s) => s.size, () => 0);
    snapshotBytes.set(only, (snapshotBytes.get(only) ?? 0) + size);
  }

  const measure = (row: unknown, items: readonly StoredItem[], first: readonly string[]) => {
    const used = Math.max(...[...items.map((item) => item.used), latest(first)].filter((ms) => !Number.isNaN(ms)));
    return {
      counts: sum(items),
      bytes: items.reduce((total, item) => total + item.bytes, 0) + (snapshotBytes.get(row) ?? 0),
      lastUsed: Number.isFinite(used) ? new Date(used).toISOString() : null,
    };
  };

  const rows = [...folders].map(([key, folder]): ScannedRow => {
    const deletedItems = folder.items.filter((item) => deleted.has(item));
    const inFolder = (file: string) => file.slice(folder.path.length).replace(/^[\\/]/, "").split(path.sep).join("/");
    return {
      id: sha1OfText(key),
      name: path.basename(folder.path) || folder.path,
      folder: within(folder.path, context.home) ? `~${folder.path.slice(context.home.length)}` : folder.path,
      state: states.get(folder) ?? "found",
      blocked: blockOf(folder.path, context),
      ...measure(folder, folder.items, folder.first),
      deleted: { documents: new Set(deletedItems.map((item) => item.path)).size, counts: sum(deletedItems) },
      items: folder.items,
      deletedItems,
      deletedWithNotes: deletedItems
        .filter((item) => item.counts.notes > 0)
        .map((item) => inFolder(item.path ?? ""))
        .sort(),
      workspaces: folder.workspaces,
      root: folder.path,
    };
  });
  const rank = (row: ScannedRow) => (row.blocked?.kind === "open" ? 0 : row.state === "found" ? 2 : 1);
  rows.sort((a, b) => rank(a) - rank(b) || (a.name ?? "").localeCompare(b.name ?? "") || (a.folder ?? "").localeCompare(b.folder ?? ""));

  if (others.length > 0) {
    const open = context.open;
    const agent = context.agents.find((a) => others.some((item) => item.path !== null && within(item.path, a.root)));
    rows.push({
      id: OTHER,
      name: null,
      folder: null,
      state: "found",
      blocked:
        open !== null && others.some((item) => item.path !== null && within(item.path, open))
          ? { kind: "inside-open" }
          : agent === undefined
            ? null
            : { kind: "agent", client: agent.client },
      ...measure(OTHER, others, []),
      deleted: { documents: 0, counts: { ...NONE } },
      items: others,
      deletedItems: [],
      deletedWithNotes: [],
      workspaces: [],
      root: null,
    });
  }

  const long = now - UNUSED_DAYS * DAY_MS;
  return {
    rows,
    bytes: await sizeOf(dataDir),
    unreadable,
    longUnused: rows.filter((r) => r.state === "not-found" && r.lastUsed !== null && Date.parse(r.lastUsed) < long).length,
  };
}

/** What the page gets: no paths of files, nor what a removal takes. */
export function storedDataView(scan: StoredScan): StoredData {
  return {
    ...scan,
    rows: scan.rows.map(({ items: _items, deletedItems: _deleted, deletedWithNotes: _names, workspaces: _keys, root: _root, ...row }) => row),
  };
}

/** A folder that moved, with the folders inside it that were opened too. */
export interface MovePlan {
  from: string;
  to: string;
  items: StoredItem[];
  workspaces: string[];
  counts: StoredCounts;
  /** Its documents, and how many of them are in the new place. */
  documents: number;
  found: number;
}

/** The new place of `p`, inside `from` before it moved to `to`; `p` itself elsewhere. */
export function rebased(p: string, from: string, to: string): string {
  return within(p, from) ? path.join(to, p.slice(from.length)) : p;
}

/** What moving the data of `row`, a folder that isn't found, to the folder `to` (a real path) takes. */
export async function planMove(scan: StoredScan, row: ScannedRow, to: string): Promise<MovePlan | null> {
  const from = row.root;
  if (from === null || row.state === "found") return null;
  const rows = scan.rows.filter((r) => r.root !== null && within(r.root, from));
  const items = rows.flatMap((r) => r.items);
  const files = [...new Set(items.flatMap((item) => (item.path === null ? [] : [item.path])))];
  const gone = await Promise.all(files.map((file) => isGone(rebased(file, from, to))));
  return {
    from,
    to,
    items,
    workspaces: rows.flatMap((r) => r.workspaces),
    counts: sum(items),
    documents: files.length,
    found: gone.filter((g) => !g).length,
  };
}

/** The items that removing `part` of `row` takes. */
export function itemsOf(row: ScannedRow, part: StoredPart): StoredItem[] {
  return part === "all" ? row.items : row.deletedItems;
}
