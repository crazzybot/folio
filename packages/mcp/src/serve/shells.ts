/**
 * shells.ts — The desktop apps connected to the server (desktop/src/server.ts):
 * each holds `GET /hold` on the socket, and the server tells it things on
 * that answer, one JSON line each. Opening a folder for `/folio:open`, and
 * moving a folder to the Trash for Stored data: the server is plain Node,
 * and only the app can use the system's Trash (Electron's shell.trashItem).
 */

import { randomUUID } from "node:crypto";
import type http from "node:http";

/** How long the app has to move a folder to the Trash. */
const TRASH_TIMEOUT_MS = 60_000;

export class Shells {
  private readonly held = new Set<http.ServerResponse>();
  private readonly trashing = new Map<string, { resolve: () => void; reject: (err: Error) => void }>();

  /** A desktop app's held answer: it gets the events until it closes. */
  add(res: http.ServerResponse): void {
    this.held.add(res);
    res.once("close", () => this.held.delete(res));
  }

  get count(): number {
    return this.held.size;
  }

  /** Tell the newest app; false when none is connected. */
  send(event: Record<string, unknown>): boolean {
    const shell = [...this.held].at(-1);
    shell?.write(`${JSON.stringify(event)}\n`);
    return shell !== undefined;
  }

  /** Ask the app to move `folder` to the Trash; rejects when no app is connected, or it couldn't. */
  trash(folder: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const id = randomUUID();
      const timer = setTimeout(() => this.trashed(id, "The Trash didn't answer"), TRASH_TIMEOUT_MS);
      this.trashing.set(id, {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      if (!this.send({ event: "trash", id, folder })) this.trashed(id, "The Folio app isn't running");
    });
  }

  /** The app's answer to a `trash` event: `error` when it couldn't. */
  trashed(id: string, error: string | null): void {
    const waiting = this.trashing.get(id);
    if (waiting === undefined) return;
    this.trashing.delete(id);
    if (error === null) waiting.resolve();
    else waiting.reject(new Error(error));
  }

  /** The server stops: the apps' answers end. */
  endAll(): void {
    for (const res of this.held) res.end();
    for (const id of [...this.trashing.keys()]) this.trashed(id, "The Folio server stopped");
  }
}
