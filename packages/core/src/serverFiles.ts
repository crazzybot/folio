/**
 * serverFiles.ts — Where the Folio server's files are in the data folder, and
 * `server.json`, which says a server runs and how to reach it.
 *
 *   server.json   written by the server once it listens; removed when it exits
 *   server.lock   taken by a client while it starts a server, so only one does
 *   server.pid    held by the server for its life: a second one exits
 *   server.sock   the socket local clients call (a named pipe on Windows)
 *   server.restart  left by Restart Folio Server for a few seconds: the newest
 *                 client the server had seen, which starts the next one
 *   logs/         the server's output, as a detached process has no terminal
 */

import { createHash } from "node:crypto";
import { promises as fs, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const VERSION = 1;

export interface ServerFiles {
  json: string;
  lock: string;
  pid: string;
  socket: string;
  logs: string;
  restart: string;
}

export function serverFiles(dataDir: string, platform: NodeJS.Platform = process.platform): ServerFiles {
  return {
    json: path.join(dataDir, "server.json"),
    lock: path.join(dataDir, "server.lock"),
    pid: path.join(dataDir, "server.pid"),
    // A named pipe has no folder: one per data folder, by its path's hash
    socket:
      platform === "win32"
        ? `\\\\.\\pipe\\folio-${createHash("sha1").update(path.resolve(dataDir)).digest("hex").slice(0, 16)}`
        : path.join(dataDir, "server.sock"),
    logs: path.join(dataDir, "logs"),
    restart: path.join(dataDir, "server.restart"),
  };
}

/** What `server.json` says. The token for browsers isn't in it: it never touches the disk. */
export interface ServerInfo {
  version: number;
  pid: number;
  serverVersion: string;
  port: number;
  socket: string;
  startedAt: string;
}

export function parseServerInfo(value: unknown): ServerInfo | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v["version"] !== VERSION) return null;
  const { pid, serverVersion, port, socket, startedAt } = v;
  if (!Number.isInteger(pid) || typeof serverVersion !== "string" || !Number.isInteger(port)) return null;
  if (typeof socket !== "string" || typeof startedAt !== "string") return null;
  return { version: VERSION, pid: pid as number, serverVersion, port: port as number, socket, startedAt };
}

export async function readServerInfo(file: string): Promise<ServerInfo | null> {
  try {
    return parseServerInfo(JSON.parse(await fs.readFile(file, "utf8")));
  } catch {
    return null;
  }
}

/** Write `server.json` whole, by temp file and rename: a client never reads half of it. */
export async function writeServerInfo(file: string, info: Omit<ServerInfo, "version">): Promise<void> {
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify({ version: VERSION, ...info }, null, 2)}\n`);
  await fs.rename(temporary, file);
}

/** Remove `server.json` if it's still this process's (a newer server may have written its own). Synchronous, for exit. */
export function removeServerInfo(file: string, pid: number): void {
  try {
    const info = parseServerInfo(JSON.parse(readFileSync(file, "utf8")));
    if (info?.pid === pid) rmSync(file, { force: true });
  } catch {
    // Gone already, or not ours to read
  }
}

/**
 * Take a lock file: create it with our pid, failing if it's there. One whose
 * process is gone is stale: removed, and taken again. Resolves to whether
 * it's ours.
 */
export async function takeLock(file: string, alive: (pid: number) => boolean): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await fs.writeFile(file, `${process.pid}\n`, { flag: "wx" });
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
    const holder = Number.parseInt(await fs.readFile(file, "utf8").catch(() => ""), 10);
    // Being written right now: an empty file isn't stale
    if (Number.isNaN(holder) || alive(holder)) return false;
    await fs.rm(file, { force: true });
  }
  return false;
}

/** Remove a lock if it's ours. Synchronous, for exit. */
export function releaseLock(file: string): void {
  try {
    if (Number.parseInt(readFileSync(file, "utf8"), 10) === process.pid) rmSync(file, { force: true });
  } catch {
    // Gone already
  }
}

/** What `server.restart` says: the version that should start the next server, until when. */
export interface RestartWanted {
  version: string;
  /** Milliseconds since the epoch; past it, any client starts one. */
  until: number;
}

export async function readRestart(file: string): Promise<RestartWanted | null> {
  try {
    const value = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
    const { version, until } = value;
    return typeof version === "string" && typeof until === "number" ? { version, until } : null;
  } catch {
    return null;
  }
}

/** Synchronous, as the server writes it on its way out. */
export function writeRestart(file: string, wanted: RestartWanted): void {
  writeFileSync(file, `${JSON.stringify(wanted)}\n`);
}

export function removeRestart(file: string): void {
  rmSync(file, { force: true });
}
