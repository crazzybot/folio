/**
 * storedData.ts — Removing what Folio keeps about a folder (Settings →
 * Stored data, docs/design/stored-data.md): to the Trash, or for good.
 * What a removal takes is worked out in packages/core/src/storedData.ts.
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

import { randomBytes } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { processAlive } from "../../packages/core/src/agents";
import { realPath } from "../../packages/core/src/marks";
import type { MarksStore } from "../../packages/core/src/marks";
import type { ReadsStore } from "../../packages/core/src/reads";
import { relocateRequest } from "../../packages/core/src/requests";
import { itemsOf, rebased, sha1OfText } from "../../packages/core/src/storedData";
import type { MovePlan, ScannedRow, StoredItem } from "../../packages/core/src/storedData";
import type { StoredCounts, StoredPart } from "../../packages/core/src/storedDataTypes";

const FOLDERS = ["marks", "reads", "requests", "snapshots"] as const;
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
