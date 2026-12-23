/**
 * client.ts — The core's client of the Folio server
 * (packages/core/src/serverClient.ts), knowing this package's version: a
 * server older than it is `older`, for the UI to say a newer Folio is
 * installed. The desktop app uses the core's directly.
 */

import { processAlive } from "../../../core/src/agents";
import { ensureServer as ensure, findServer as find } from "../../../core/src/serverClient";
import type { FoundServer, ServerCommand } from "../../../core/src/serverClient";
import { VERSION } from "../version";

export { callSocket, ServerTooOld, VERSION_HEADER } from "../../../core/src/serverClient";
export type { FoundServer, Health, ServerCommand } from "../../../core/src/serverClient";

export function findServer(dataDir: string, alive: (pid: number) => boolean = processAlive, clientVersion: string = VERSION): Promise<FoundServer | null> {
  return find(dataDir, alive, clientVersion);
}

export function ensureServer(dataDir: string, command: ServerCommand, timeoutMs?: number): Promise<FoundServer> {
  return ensure(dataDir, command, timeoutMs, VERSION);
}
