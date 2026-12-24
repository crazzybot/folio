/**
 * stored.ts — Settings → Stored data, done by the server: what Folio keeps
 * in ~/.folio by folder, removing a folder's data and moving it to where
 * the folder is now (core/src/storedData.ts). Socket-only routes, called by
 * the desktop app, which asks the user in its own dialogs: a change is
 * checked first (`confirm`, `plan-move`), which answers the dialog's words
 * and an id; then made with that id, as it is then, after a new look
 * (docs/design/folio-server.md, Stored data). A tab can't reach any of it.
 */

import { randomUUID } from "node:crypto";
import os from "node:os";
import { liveAgents } from "../../../core/src/agents";
import { filesOnOtherBranches } from "../../../core/src/git";
import { realPath } from "../../../core/src/marks";
import {
  collectImages,
  collectSnapshots,
  confirmation,
  finishRemovals,
  forGoodConfirmation,
  moveConfirmation,
  moveStored,
  planMove,
  RemovalError,
  removeStored,
  scanStoredData,
  storedDataView,
} from "../../../core/src/storedData";
import type { MovePlan, ScannedRow, StoredScan, Stores } from "../../../core/src/storedData";
import type { StoredData, StoredMove, StoredPart, StoredRemoval } from "../../../core/src/storedDataTypes";
import { ApiError, fields } from "./api";

/** How long a checked change waits for the user's answer in the app's dialog. */
const PENDING_MS = 30 * 60_000;

type Pending = { kind: "remove"; rowId: string; part: StoredPart; open: string | null; row: ScannedRow } | { kind: "move"; rowId: string; to: string; open: string | null };

export interface StoredOptions {
  stores: Stores;
  /** Move a folder to the system's Trash (the app does it: shells.ts). */
  trash: (folder: string) => Promise<void>;
  /** After a change: every workspace's marks, reads and messages are read again. */
  changed: () => void;
}

const GONE = "Folio has no data for it any more.";

export class StoredRoutes {
  private readonly pending = new Map<string, { change: Pending; timer: NodeJS.Timeout }>();
  private busy = false;

  constructor(private readonly options: StoredOptions) {}

  /** At the app's start: finish what a removal cut short, and drop the versions and screenshots nothing uses. */
  async tidy(): Promise<void> {
    await finishRemovals(this.options.stores.dataDir, this.options.trash);
    await collectSnapshots(this.options.stores);
    await collectImages(this.options.stores);
  }

  private async scanWithAgents(open: string | null): Promise<StoredScan> {
    const agents = (await liveAgents(this.options.stores.dataDir)).map(({ root, client }) => ({ root: realPath(root), client }));
    return scanStoredData(this.options.stores.dataDir, {
      open: open === null ? null : realPath(open),
      agents,
      onOtherBranches: filesOnOtherBranches,
      home: realPath(os.homedir()),
    });
  }

  /** A socket route under `/stored`: the answer, or null for none here. */
  async handle(method: string, route: string, query: URLSearchParams, body: unknown): Promise<unknown> {
    if (method === "GET" && route === "/stored") return this.list(openOf(query.get("open")));
    const f = fields(body);
    if (method === "POST" && route === "/stored/confirm") return this.confirm(text(f["rowId"]), partOf(f["part"]), openOf(f["open"]));
    if (method === "POST" && route === "/stored/remove") return this.remove(text(f["id"]), f["how"] === "for-good" ? "for-good" : "trash");
    if (method === "POST" && route === "/stored/plan-move") return this.planMove(text(f["rowId"]), text(f["to"]), openOf(f["open"]));
    if (method === "POST" && route === "/stored/move") return this.move(text(f["id"]));
    if (method === "POST" && route === "/stored/cancel") {
      this.drop(text(f["id"]));
      return { ok: true };
    }
    return null;
  }

  async list(open: string | null): Promise<StoredData> {
    return storedDataView(await this.scanWithAgents(open));
  }

  /** Whether a row's part can go now, and the dialog's words for it. */
  async confirm(rowId: string, part: StoredPart, open: string | null): Promise<{ status: "failed"; message: string } | { status: "ask"; id: string; message: string; detail: string; forGood: { message: string; detail: string } }> {
    const row = removable(await this.scanWithAgents(open), rowId, part);
    if (typeof row === "string") return { status: "failed", message: row };
    const id = this.keep({ kind: "remove", rowId, part, open, row });
    return { status: "ask", id, ...confirmation(row, part, trashName()), forGood: forGoodConfirmation(row, part) };
  }

  /** Remove what the user confirmed, as it is now. */
  async remove(id: string, how: "trash" | "for-good"): Promise<StoredRemoval> {
    const change = this.take(id);
    if (change?.kind !== "remove") return { status: "failed", message: GONE };
    return this.one(async () => {
      // The dialogs can stay open for long: what's in use or changed since is seen now
      const current = removable(await this.scanWithAgents(change.open), change.rowId, change.part);
      if (typeof current === "string") return { status: "failed", message: current };
      try {
        const { kept } = await removeStored(this.options.stores, change.row, current, change.part, how === "for-good" ? "for-good" : { trash: this.options.trash });
        return { status: "removed", kept };
      } catch (err) {
        if (!(err instanceof RemovalError)) throw err;
        return { status: "failed", message: `Nothing was removed: ${err.message}` };
      } finally {
        this.options.changed();
      }
    });
  }

  /** Where a row's data would move to the folder `to`, and the dialog's words for it. */
  async planMove(rowId: string, to: string, open: string | null): Promise<{ status: "failed"; message: string } | { status: "ask"; id: string; warning: boolean; message: string; detail: string }> {
    const plan = await this.planned(rowId, to, open);
    if (plan === null) return { status: "failed", message: movedFailed() };
    const id = this.keep({ kind: "move", rowId, to, open });
    // Merged data can't be told apart again: the app asks more carefully
    return { status: "ask", id, warning: plan.documents > 0 && plan.found === 0, ...moveConfirmation(plan) };
  }

  async move(id: string): Promise<StoredMove> {
    const change = this.take(id);
    if (change?.kind !== "move") return { status: "failed", message: GONE };
    return this.one(async () => {
      const plan = await this.planned(change.rowId, change.to, change.open);
      if (plan === null) return { status: "failed", message: movedFailed() };
      try {
        const { kept } = await moveStored(this.options.stores, plan);
        return { status: "moved", to: baseName(plan.to), kept };
      } finally {
        this.options.changed();
      }
    });
  }

  private async planned(rowId: string, to: string, open: string | null): Promise<MovePlan | null> {
    const scan = await this.scanWithAgents(open);
    const now = scan.rows.find((r) => r.id === rowId);
    return now === undefined || now.blocked !== null ? null : planMove(scan, now, realPath(to));
  }

  /** One change at a time: a second, from another window, waits for none and is refused. */
  private async one<T extends { status: string }>(change: () => Promise<T>): Promise<T | { status: "failed"; message: string }> {
    if (this.busy) return { status: "failed", message: "Another change to stored data is under way." };
    this.busy = true;
    try {
      return await change();
    } finally {
      this.busy = false;
    }
  }

  private keep(change: Pending): string {
    const id = randomUUID();
    this.pending.set(id, { change, timer: setTimeout(() => this.drop(id), PENDING_MS) });
    return id;
  }

  private take(id: string): Pending | undefined {
    const kept = this.pending.get(id);
    this.drop(id);
    return kept?.change;
  }

  private drop(id: string): void {
    const kept = this.pending.get(id);
    if (kept === undefined) return;
    clearTimeout(kept.timer);
    this.pending.delete(id);
  }

  close(): void {
    for (const id of [...this.pending.keys()]) this.drop(id);
  }
}

/** A row's part that can be removed now, or why not, in words for the user. */
function removable(scan: StoredScan, rowId: string, part: StoredPart): ScannedRow | string {
  const row = scan.rows.find((r) => r.id === rowId);
  if (row === undefined) return GONE;
  if (part === "deleted") return row.deletedItems.length > 0 ? row : "It has no data of deleted documents any more.";
  if (row.blocked?.kind === "agent") return `${row.blocked.client} is in a review loop there.`;
  return row.blocked === null ? row : "It's in the open folder. Open another folder first.";
}

const movedFailed = () => "Nothing was moved: the folder is back, or in use.";

function trashName(): string {
  return process.platform === "win32" ? "Recycle Bin" : "Trash";
}

function baseName(p: string): string {
  return p.split(/[\\/]/).filter((s) => s !== "").at(-1) ?? p;
}

function text(value: unknown): string {
  if (typeof value !== "string" || value === "") throw new ApiError(400, "Expected a string");
  return value;
}

function openOf(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function partOf(value: unknown): StoredPart {
  if (value !== "all" && value !== "deleted") throw new ApiError(400, "Part must be all or deleted");
  return value;
}
