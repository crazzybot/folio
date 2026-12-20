/**
 * viewState.ts — View preferences the page remembers (sidebar width, folder
 * tree, reading width, font size…), kept in a JSON file: the desktop app's
 * view-state.json in its data folder (desktop/src/viewState.ts), and the
 * Folio server's browser-view-state.json in ~/.folio
 * (packages/mcp/src/serve/daemon.ts).
 *
 * The page would use localStorage, but neither origin keeps it: Chromium
 * doesn't for the app's own app:// scheme, and the server's port changes
 * with each start. So the page loads these once at startup and sends each
 * change here. Unlike settings.json, this is app state, not something to
 * edit by hand.
 */

import fs from "node:fs";
import path from "node:path";

// The page decides keys and values; keep what it can store bounded
const MAX_ENTRIES = 100;
const MAX_KEY_LENGTH = 100;
const MAX_VALUE_LENGTH = 64 * 1024;
const SAVE_DELAY_MS = 300;

export class ViewState {
  private values = new Map<string, string>();
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly file: string) {}

  load(): void {
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return;
      this.values = new Map(
        Object.entries(raw as Record<string, unknown>)
          .filter((entry): entry is [string, string] => typeof entry[1] === "string")
          .slice(0, MAX_ENTRIES),
      );
    } catch {
      // Missing or unreadable: defaults
    }
  }

  /** All values, for the page to read at startup. */
  snapshot(): Record<string, string> {
    return Object.fromEntries(this.values);
  }

  /** Store one value (ignored if it's not a short string key and string value). */
  set(key: unknown, value: unknown): void {
    if (typeof key !== "string" || typeof value !== "string") return;
    if (key.length === 0 || key.length > MAX_KEY_LENGTH || value.length > MAX_VALUE_LENGTH) return;
    if (!this.values.has(key) && this.values.size >= MAX_ENTRIES) return;
    if (this.values.get(key) === value) return;
    this.values.set(key, value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), SAVE_DELAY_MS);
  }

  /** Write pending changes now (also called on quit). */
  save(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.snapshot(), null, 2) + "\n");
    } catch {
      // Not remembered this time
    }
  }

  /** Whether a change is still waiting to be written. */
  get pending(): boolean {
    return this.timer !== undefined;
  }
}
