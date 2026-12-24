/**
 * storedData.ts — What Folio keeps in its data folder, by the folder it
 * belongs to, and what removing some of it takes (Settings → Stored data,
 * docs/design/stored-data.md). The first part only reads; the
 * desktop app's part, at the end, moves and removes the files.
 *
 * "Not found" never means "deleted" here: a folder may be on a drive that
 * isn't connected, and a document on another branch.
 */

import { createHash, randomBytes } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import type { Dirent } from "node:fs";
import path from "node:path";
import { processAlive } from "./agents";
import { imagesOf, noteImageName } from "./markTypes";
import type { Reply } from "./markTypes";
import { isRecordId, locationKey, parseMarksRecord, realPath, storedNote } from "./marks";
import type { MarksRecord, MarksStore } from "./marks";
import { mentionedImages } from "./noteImages";
import { parseReadRecord, versionsOf } from "./reads";
import type { ReadsStore } from "./reads";
import { parseAgentRecord, parseRequest, relocateRequest } from "./requests";
import { UNUSED_DAYS } from "./storedDataTypes";
import type { StoredBlock, StoredCounts, StoredData, StoredPart, StoredRow } from "./storedDataTypes";

export type * from "./storedDataTypes";

const DAY_MS = 24 * 60 * 60_000;
const READ_AT_ONCE = 64;
const REQUEST = /^([0-9a-f-]{8,64})\.json$/i;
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
  /** The screenshots on its notes or message, by file name: they may go with it too. */
  images: string[];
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

function marksImages(record: MarksRecord): string[] {
  const own = storedNote(record.documentNote);
  const threads = [...record.highlights, ...(own === null ? [] : [own])];
  return threads.flatMap((t) => [t, ...(Array.isArray(t.replies) ? t.replies : [])].flatMap(imagesOf).map(noteImageName));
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
          documents.push({ ...base, path: record.path, versions, images: marksImages(record), used: marksUsed(record), counts: marksCounts(record) });
        }
      } else {
        const record = parseReadRecord(text);
        if (record === null) unreadable++;
        else {
          const read = versionsOf(record);
          const used = latest(read.map((v) => v.at));
          documents.push({ ...base, path: record.path, versions: read.map((v) => v.sha1), images: [], used, counts: { ...NONE, read: 1 } });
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
      images: imagesOf(record).map(noteImageName),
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

  // A snapshot or a screenshot counts for a row when no other row points at it
  const users = new Map<string, Set<unknown>>();
  const uses = (row: unknown, items: readonly StoredItem[]) => {
    for (const name of items.flatMap((item) => [...item.versions.map((version) => `snapshots/${version}.md.gz`), ...item.images.map((image) => `images/${image}`)])) {
      users.set(name, (users.get(name) ?? new Set()).add(row));
    }
  };
  for (const folder of folders.values()) uses(folder, folder.items);
  uses(OTHER, others);
  const ownBytes = new Map<unknown, number>();
  for (const folder of ["snapshots", "images"]) {
    for (const name of await list(path.join(dataDir, folder))) {
      const rows = users.get(`${folder}/${name}`);
      const [only] = rows ?? [];
      if (rows?.size !== 1) continue;
      const size = await fs.stat(path.join(dataDir, folder, name)).then((s) => s.size, () => 0);
      ownBytes.set(only, (ownBytes.get(only) ?? 0) + size);
    }
  }

  const measure = (row: unknown, items: readonly StoredItem[], first: readonly string[]) => {
    const used = Math.max(...[...items.map((item) => item.used), latest(first)].filter((ms) => !Number.isNaN(ms)));
    return {
      counts: sum(items),
      bytes: items.reduce((total, item) => total + item.bytes, 0) + (ownBytes.get(row) ?? 0),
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

// The desktop app's part.

/**
 * Removing what Folio keeps about a folder (Settings →
 * Stored data, docs/design/stored-data.md): to the Trash, or for good.
 * What a removal takes is worked out above.
 *
 * The files are first moved, by rename, to a folder of their own in the data
 * folder: `removing-<pid>-<random>`, with one folder in it, named for the
 * Trash and laid out as the data folder is. A file that turns out to have
 * changed since it was counted goes straight back. From there they go to
 * the Trash together; or, for good, the folder becomes `deleting-…` and is
 * deleted. Stopped before that, the next start puts them back
 * (`finishRemovals`), and nothing the user wrote is ever deleted on the way.
 *
 * No Electron imports, so it can be tested: the Trash is an argument.
 */

const FOLDERS = ["marks", "reads", "requests", "snapshots", "images"] as const;
const REMOVING = /^removing-(\d+)-[0-9a-f]+$/;
const DELETING = /^deleting-\d+-[0-9a-f]+$/;
const NAMES_SHOWN = 10;

export interface Stores {
  dataDir: string;
  marks: MarksStore;
  reads: ReadsStore;
}

type Trash = (folder: string) => Promise<void>;

// ---------------------------------------------------------------------------
// Moving files
// ---------------------------------------------------------------------------

/** Move `from` to `to` unless there's a file at `to`; resolves to whether it moved. */
async function putBack(from: string, to: string): Promise<boolean> {
  await fs.mkdir(path.dirname(to), { recursive: true });
  try {
    // A link is refused when `to` exists, where a rename would replace it
    await fs.link(from, to);
    await fs.rm(from, { force: true });
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST" || existsSync(to)) return false;
    // A file system without links
    await fs.rename(from, to);
    return true;
  }
}

/** Move `item`'s files from the data folder to `staged`, all or none: false when one changed since it was counted. */
async function take(dataDir: string, staged: string, item: StoredItem): Promise<boolean> {
  const moved: string[] = [];
  let same = true;
  for (const { name, sha1 } of item.files) {
    const to = path.join(staged, ...name.split("/"));
    try {
      await fs.mkdir(path.dirname(to), { recursive: true });
      await fs.rename(path.join(dataDir, ...name.split("/")), to);
      moved.push(name);
      // Checked once it's moved: nobody can change it in between
      same = sha1OfText(await fs.readFile(to, "utf8")) === sha1;
    } catch {
      same = false;
    }
    if (!same) break;
  }
  // An agent answered a message that had no answer yet
  if (same && item.kind === "request" && item.files.length === 1) {
    same = !existsSync(path.join(dataDir, "requests", `${item.id}.agent.json`));
  }
  if (!same) for (const name of moved) await putBack(path.join(staged, ...name.split("/")), path.join(dataDir, ...name.split("/")));
  return same;
}

/** Put every file in `staged` back; resolves to whether all could go. */
async function putAllBack(dataDir: string, staged: string): Promise<boolean> {
  let all = true;
  for (const folder of FOLDERS) {
    for (const name of await fs.readdir(path.join(staged, folder)).catch(() => [])) {
      const back = await putBack(path.join(staged, folder, name), path.join(dataDir, folder, name)).catch(() => false);
      all &&= back;
    }
  }
  return all;
}

/** A file name the Trash of any system takes. */
function fileName(text: string): string {
  return text.replace(/[\\/:*?"<>|\p{Cc}]/gu, "-").slice(0, 120);
}

// ---------------------------------------------------------------------------
// Removing
// ---------------------------------------------------------------------------

/** Thrown when nothing was removed; its message is for the user. */
export class RemovalError extends Error {}

/**
 * Remove `part` of a row's data: what was in it when the user confirmed
 * (`confirmed`) and still is now (`current`, scanned since). Resolves to how
 * many documents and messages were kept because they changed meanwhile.
 * Throws a RemovalError, with everything back in place, when the Trash
 * can't be used.
 */
export async function removeStored(
  { dataDir, marks, reads }: Stores,
  confirmed: ScannedRow,
  current: ScannedRow,
  part: StoredPart,
  how: { trash: Trash } | "for-good",
  today = new Date(),
): Promise<{ kept: number }> {
  const key = (item: StoredItem) => `${item.kind}/${item.id}`;
  const content = (item: StoredItem) => item.files.map((f) => f.sha1).join();
  const now = new Map(itemsOf(current, part).map((item) => [key(item), item]));
  const items: StoredItem[] = [];
  // A document by its path: its marks and its reads are one document kept
  const kept = new Set<string>();
  const keep = (item: StoredItem) => kept.add(item.path ?? item.id);
  for (const item of itemsOf(confirmed, part)) {
    const same = now.get(key(item));
    now.delete(key(item));
    if (same !== undefined && content(same) === content(item)) items.push(item);
    else keep(item);
  }
  // New since the confirmation
  for (const item of now.values()) keep(item);

  const id = `${process.pid}-${randomBytes(4).toString("hex")}`;
  const removing = path.join(dataDir, `removing-${id}`);
  const deleting = path.join(dataDir, `deleting-${id}`);
  const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  const staged = path.join(removing, fileName(`Folio data - ${confirmed.name ?? "other documents"} - ${day}`));
  await fs.mkdir(staged, { recursive: true });

  let forgotten: Record<string, string> = {};
  const restore = async (): Promise<void> => {
    const all = await reads.exclusively(async () => {
      await reads.rememberWorkspaces(forgotten);
      return putAllBack(dataDir, staged);
    });
    // Left for the next start when something newer took a file's place
    if (all) await fs.rm(removing, { recursive: true, force: true });
  };

  try {
    // First: without its read history, a folder still known would show every document as new
    if (part === "all") forgotten = await reads.exclusively(() => reads.forgetWorkspaces(current.workspaces));
    const taken: StoredItem[] = [];
    for (const item of items) {
      const move = () => take(dataDir, staged, item);
      const gone = await (item.kind === "marks" ? marks.takeOut(item.id, move) : item.kind === "reads" ? reads.exclusively(move) : move());
      if (gone) taken.push(item);
      else keep(item);
    }
    await reads.exclusively(async () => {
      const used = await usedVersions({ marks, reads });
      for (const version of new Set(taken.flatMap((item) => item.versions))) {
        if (used.has(version) || !/^[0-9a-f]{40}$/.test(version)) continue;
        const name = `${version}.md.gz`;
        await fs.mkdir(path.join(staged, "snapshots"), { recursive: true });
        // Not every version has one
        await fs.rename(path.join(dataDir, "snapshots", name), path.join(staged, "snapshots", name)).catch(() => {});
      }
    });
    // The screenshots nothing left points at
    const images = new Set(taken.flatMap((item) => item.images));
    if (images.size > 0) {
      const mentioned = await mentionedImages(dataDir);
      await fs.mkdir(path.join(staged, "images"), { recursive: true });
      for (const name of images) {
        if (mentioned.has(name.slice(0, 40))) continue;
        await fs.rename(path.join(dataDir, "images", name), path.join(staged, "images", name)).catch(() => {});
      }
    }
    if (how === "for-good") await fs.rename(removing, deleting);
    else if (taken.length > 0) await how.trash(staged);
  } catch (err) {
    // What can't go back now does at the next start
    await restore().catch(() => {});
    throw new RemovalError(err instanceof Error ? err.message : String(err));
  }

  // Cut short, the next start finishes it
  await fs.rm(how === "for-good" ? deleting : removing, { recursive: true, force: true }).catch(() => {});
  return { kept: kept.size };
}

/**
 * Give a folder's data to the place it moved to (**Locate…**), merged with
 * what Folio has there. Each record is written in its new place before the
 * old one goes, so cut short it can be done again. Resolves to how many
 * documents and messages couldn't go, and stay with the old folder.
 */
export async function moveStored({ dataDir, marks, reads }: Stores, plan: MovePlan): Promise<{ kept: number }> {
  const rebase = (p: string) => rebased(p, plan.from, plan.to);
  // First: documents that are new in the new place then show as new, not as read
  const opened = await reads.exclusively(async () => {
    const seen = await reads.workspacesSeen();
    const keys = plan.workspaces.filter((root) => seen[root] !== undefined);
    await reads.rememberWorkspaces(Object.fromEntries(keys.map((root) => [realPath(rebase(root)), seen[root] ?? ""])));
    return keys;
  });
  const kept = new Set<string>();
  for (const item of plan.items) {
    try {
      if (item.path === null) await relocateRequest(dataDir, item.id, rebase);
      else await (item.kind === "marks" ? marks : reads).relocate(item.id, rebase(item.path));
    } catch {
      // The new place's record is damaged, or a newer version's
      kept.add(item.path ?? item.id);
    }
  }
  if (kept.size === 0) await reads.exclusively(() => reads.forgetWorkspaces(opened));
  return { kept: kept.size };
}

/** Every version a read record or a review round points at. Only inside `reads.exclusively`. */
async function usedVersions({ marks, reads }: Pick<Stores, "marks" | "reads">): Promise<Set<string>> {
  const used = await reads.versions();
  for (const [, record] of await marks.records()) for (const round of record.rounds ?? []) used.add(round.sha1);
  return used;
}

/**
 * Delete snapshots nothing points at any more: not a read record (any
 * version it remembers), nor a review round (the version sent).
 */
export function collectSnapshots(stores: Pick<Stores, "marks" | "reads">): Promise<number> {
  return stores.reads.exclusively(async () => stores.reads.snapshots.collect(await usedVersions(stores)));
}

/**
 * Delete the screenshots nothing points at any more, a day after they were
 * stored (note-screenshots.md §3). Not while a removal's files are out of
 * their place (another Folio's, or one that couldn't be put back): their
 * records would be missed.
 */
export async function collectImages({ dataDir, marks }: Pick<Stores, "dataDir" | "marks">, now?: number): Promise<number> {
  if ((await fs.readdir(dataDir).catch(() => [])).some((name) => REMOVING.test(name))) return 0;
  return marks.images.collect(await mentionedImages(dataDir), now);
}

/**
 * At startup: put back what a removal cut short had moved, and finish
 * deleting what was to go for good. A file whose place was taken by a newer
 * one goes to the Trash with its folder, or stays when that can't be used.
 * Another Folio's removal (a second copy, on the same data) is left to it.
 */
export async function finishRemovals(dataDir: string, trash: Trash, alive: (pid: number) => boolean = processAlive): Promise<void> {
  for (const name of await fs.readdir(dataDir).catch(() => [])) {
    const folder = path.join(dataDir, name);
    if (DELETING.test(name)) {
      await fs.rm(folder, { recursive: true, force: true }).catch(() => {});
      continue;
    }
    const pid = Number(REMOVING.exec(name)?.[1]);
    if (Number.isNaN(pid) || (pid !== process.pid && alive(pid))) continue;
    try {
      let all = true;
      for (const staged of await fs.readdir(folder)) {
        if (await putAllBack(dataDir, path.join(folder, staged))) continue;
        all = await trash(path.join(folder, staged)).then(() => all, () => false);
      }
      if (all) await fs.rm(folder, { recursive: true, force: true });
    } catch {
      // Left for the next start
    }
  }
}

// ---------------------------------------------------------------------------
// The confirmations' words
// ---------------------------------------------------------------------------

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** What goes, a line each: what the user wrote first. */
export function removalLines(counts: StoredCounts): string[] {
  const { notes, unresolved, highlights, bookmarks, read, messages } = counts;
  return [
    ...(notes > 0 ? [`${count(notes, "note")}${unresolved > 0 ? `, ${unresolved} not resolved` : ""}`] : []),
    ...(highlights > 0 ? [`${count(highlights, "highlight")} without a note`] : []),
    ...(bookmarks > 0 ? [count(bookmarks, "bookmark")] : []),
    ...(read > 0 ? [`Read history of ${count(read, "document")}`] : []),
    ...(messages > 0 ? [`${count(messages, "message")} to agents`] : []),
  ];
}

function partCounts(row: ScannedRow, part: StoredPart): StoredCounts {
  return part === "all" ? row.counts : row.deleted.counts;
}

export function confirmation(row: ScannedRow, part: StoredPart, trashName: string): { message: string; detail: string } {
  const name = row.name ?? "other documents";
  const lines = removalLines(partCounts(row, part));
  const named = row.deletedWithNotes;
  const more = named.length - NAMES_SHOWN;
  return {
    message:
      part === "all"
        ? `Remove Folio's data for ${name}?`
        : `Remove Folio's data for ${count(row.deleted.documents, "deleted document")} in ${name}?`,
    detail: [
      lines.length > 0 ? lines.join("\n") : "Only that the folder was opened in Folio.",
      ...(part === "deleted" && named.length > 0
        ? [
            `The notes are on:\n${named.slice(0, NAMES_SHOWN).join("\n")}${more > 0 ? `\nand ${more} more` : ""}`,
            "If one of these was renamed, you can move its notes to the new name first: Missing documents, in the Marks view.",
          ]
        : []),
      `The documents themselves aren't touched. From the ${trashName}, the data can be put back.`,
    ].join("\n\n"),
  };
}

/** Asked once the new folder is picked: what moves, and whether the documents are there. */
export function moveConfirmation(plan: MovePlan): { message: string; detail: string } {
  const { documents, found } = plan;
  const missing = documents - found;
  const there =
    documents === 0
      ? []
      : found === 0
        ? [`None of its ${count(documents, "document")} ${documents === 1 ? "is" : "are"} in this folder. Is it the right one?`]
        : missing === 0
          ? [documents === 1 ? "Its document is in this folder." : `All ${documents} documents are in this folder.`]
          : [`${found} of ${documents} documents are in this folder. Notes on the others move too, and show under Missing documents in the Marks view.`];
  return {
    message: `Move Folio's data for ${path.basename(plan.from)} to this folder?`,
    detail: [
      plan.to,
      ...there,
      removalLines(plan.counts).join("\n"),
      "It's added to what Folio already has for this folder. The documents themselves aren't touched.",
    ]
      .filter((part) => part !== "")
      .join("\n\n"),
  };
}

export function forGoodConfirmation(row: ScannedRow, part: StoredPart): { message: string; detail: string } {
  const lines = removalLines(partCounts(row, part));
  return { message: "Delete for good?", detail: [...lines, "This can't be undone."].join("\n") };
}
