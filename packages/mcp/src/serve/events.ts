/**
 * events.ts — Server-Sent Events for the tabs on each workspace
 * (docs/design/folio-server.md, Events): what the desktop app sends its
 * windows over IPC, as `event: <name>` with JSON data.
 *
 *   workspace:changed  markdown files changed, or the scan options did
 *   files:changed      any file changed, for the Files tab
 *   marks:changed      marks changed, here or in another process
 *   reads:changed      read records changed
 *   requests:changed   the requests, as a list
 *   agents:changed     the sessions in a review loop on it
 *   git:changed        its repositories' state
 *   settings:changed   the shared settings, as a page shows them
 *   server:newer       a newer Folio is installed than the server: its version
 *
 * A stream open is a tab on the workspace: the server counts it as a client.
 */

import type http from "node:http";

// Proxies and idle timers drop a silent connection: a comment this often keeps it
const HEARTBEAT_MS = 25_000;

export class EventStreams {
  private readonly streams = new Map<string, Set<http.ServerResponse>>();

  /** Open a stream on workspace `id`; `onClose` runs when the tab goes. */
  open(id: string, res: http.ServerResponse, onClose: () => void): void {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
    });
    // The page knows it's connected, and EventSource retries after this long
    res.write("retry: 2000\n: connected\n\n");
    let set = this.streams.get(id);
    if (set === undefined) this.streams.set(id, (set = new Set()));
    set.add(res);
    const heartbeat = setInterval(() => res.write(": ping\n\n"), HEARTBEAT_MS);
    res.once("close", () => {
      clearInterval(heartbeat);
      set.delete(res);
      if (set.size === 0) this.streams.delete(id);
      onClose();
    });
  }

  /** Send event `name` to the tabs on workspace `id`. */
  send(id: string, name: string, data: unknown = null): void {
    const set = this.streams.get(id);
    if (set === undefined) return;
    const text = `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of set) res.write(text);
  }

  /** Send event `name` to every tab. */
  sendAll(name: string, data: unknown = null): void {
    for (const id of this.streams.keys()) this.send(id, name, data);
  }

  /** End every stream on workspace `id`, or all. */
  close(id?: string): void {
    for (const [key, set] of this.streams) {
      if (id !== undefined && key !== id) continue;
      for (const res of set) res.end();
    }
  }

  count(id: string): number {
    return this.streams.get(id)?.size ?? 0;
  }
}
