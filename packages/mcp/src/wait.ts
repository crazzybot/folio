/**
 * wait.ts — `folio-mcp wait`, the background wait
 * (docs/design/background-wait.md): `folio_background_wait` hands the agent
 * its command line, the agent runs it in the background, and its exit wakes
 * the agent when notes are sent. It speaks for the MCP process `--session`,
 * and prints one line for the agent.
 *
 * It waits on the Folio server, as a long-poll on the session's route
 * (serve/sessions.ts). When the server doesn't run, or has no such session
 * (an MCP process from before sessions, or one working over the files),
 * it waits over the files as it did before; and so for the rest of its
 * time when the server goes meanwhile. The command line keeps its shape
 * and flags, so a wait from another version runs here.
 */

import { processAlive } from "../../core/src/agents";
import type { StopReason } from "../../core/src/agents";
import { Folio } from "./folio";
import { callSocket, findServer } from "./serve/client";
import { MAX_WAIT_MS } from "./serve/sessions";

// A wait gives up after this long, and says to run it again
export const BACKGROUND_WAIT_MS = 8 * 60 * 60_000;
// The server's answer comes this long after the wait asked, at most
const WAIT_SLACK_MS = 30_000;

export interface WaitArgs {
  root: string;
  dataDir: string;
  session: number;
  since: string;
  client: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Whether the session's MCP process runs; for tests. */
  alive?: (pid: number) => boolean;
}

type Waited = "sent" | "gone" | StopReason | null;

/** Wait for the session's notes; resolves as Folio.waitForSend does. */
export async function waitForSend(args: WaitArgs): Promise<Waited> {
  const deadline = Date.now() + (args.timeoutMs ?? BACKGROUND_WAIT_MS);
  const alive = args.alive ?? processAlive;
  const server = await findServer(args.dataDir).catch(() => null);
  if (server !== null) {
    for (;;) {
      const left = deadline - Date.now();
      if (left <= 0) return null;
      // In turns no longer than the server's longest: each renews the session's presence
      const turn = Math.min(left, MAX_WAIT_MS);
      const params = new URLSearchParams({ since: args.since, timeoutMs: String(turn), client: args.client });
      let answer;
      try {
        answer = await callSocket<{ result?: Waited }>(server.socket, "GET", `/api/sessions/${args.session}/wait-send?${params}`, undefined, turn + WAIT_SLACK_MS, args.signal);
      } catch {
        if (args.signal?.aborted === true) return null;
        // The server went meanwhile: the files, for the rest of the time
        break;
      }
      // 404: no such session there, as for a process working over the files
      if (answer.status !== 200) break;
      const result = answer.body.result ?? null;
      if (result !== null || args.signal?.aborted === true) return result;
    }
  }
  const left = deadline - Date.now();
  if (left <= 0) return null;
  const folio = new Folio({ root: args.root, dataDir: args.dataDir, session: args.session, watch: false });
  try {
    return await folio.waitForSend({ since: args.since, timeoutMs: left, signal: args.signal, alive: () => alive(args.session) }, args.client);
  } finally {
    folio.close();
  }
}

/** The line the agent reads for what the wait resolved to; null: nothing to say. */
export function waitLine(result: Waited, since: string, aborted: boolean): string | null {
  if (result === "sent") {
    return `Notes or a message sent from Folio. Get them with folio_wait_for_review, since: "${since}", then address them and start the background wait again.`;
  }
  if (result === "ended" || result === "closed" || result === "quit") {
    const why = { ended: "The user ended the review loop in Folio", closed: "The user closed this folder in Folio", quit: "Folio was closed" }[result];
    return `${why}, which ends the review loop. Don't wait again unless the user asks you to; tell them in one line that the loop has ended.`;
  }
  if (result === null && !aborted) return `Still no notes. Run folio_background_wait again with since: "${since}" to keep waiting.`;
  // "gone" or stopped: nothing to tell an agent that isn't there or stopped it
  return null;
}
