/**
 * events.ts — The tab's event stream from the Folio server
 * (packages/mcp/src/serve/events.ts): what the desktop app's main process
 * sends its windows, as Server-Sent Events. Read with fetch, since
 * EventSource can't send the token's header; started again after a drop,
 * which the server counts as the tab leaving and coming back.
 */

import type { ApiClient } from "./client";

type Listener = (data: unknown) => void;

const RETRY_MS = 2_000;

/** Parse an event stream's text: each complete event's name and data; the rest is left for the next chunk. */
export function parseEvents(buffer: string): { events: { name: string; data: unknown }[]; rest: string } {
  const events: { name: string; data: unknown }[] = [];
  let rest = buffer;
  let end: number;
  while ((end = rest.indexOf("\n\n")) >= 0) {
    const block = rest.slice(0, end);
    rest = rest.slice(end + 2);
    let name: string | null = null;
    let data = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event: ")) name = line.slice(7);
      else if (line.startsWith("data: ")) data += line.slice(6);
    }
    if (name === null) continue;
    try {
      events.push({ name, data: data === "" ? null : JSON.parse(data) });
    } catch {
      // A malformed event is skipped
    }
  }
  return { events, rest };
}

export class EventStream {
  private readonly listeners = new Map<string, Set<Listener>>();
  private started = false;
  /** Called after a drop, once the stream is back: what changed meanwhile wasn't told. */
  onReconnect: () => void = () => {};
  /** The server refused the stream: the workspace closed or the server restarted with new tokens. */
  onRefused: (status: number) => void = () => {};

  constructor(private readonly client: ApiClient) {}

  /** Subscribe to event `name`; returns an unsubscribe function. The stream opens on the first. */
  on(name: string, listener: Listener): () => void {
    let set = this.listeners.get(name);
    if (set === undefined) this.listeners.set(name, (set = new Set()));
    set.add(listener);
    if (!this.started) {
      this.started = true;
      void this.run();
    }
    return () => set.delete(listener);
  }

  private emit(name: string, data: unknown): void {
    for (const listener of this.listeners.get(name) ?? []) listener(data);
  }

  private async run(): Promise<void> {
    let dropped = false;
    for (;;) {
      try {
        const response = await fetch(this.client.base + "events", { headers: this.client.headers() });
        if (response.status === 401 || response.status === 404) {
          this.onRefused(response.status);
          return;
        }
        if (!response.ok || response.body === null) throw new Error(`Events: ${response.status}`);
        if (dropped) this.onReconnect();
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const parsed = parseEvents(buffer + value);
          buffer = parsed.rest;
          for (const { name, data } of parsed.events) this.emit(name, data);
        }
      } catch {
        // The server's gone for now: try again
      }
      dropped = true;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}
