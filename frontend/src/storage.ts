/**
 * storage.ts — Where view preferences are remembered (sidebar width, folder
 * tree, reading width, font size…): string keys and values, read
 * synchronously so the first render already uses them.
 *
 * Desktop app: kept by the main process in view-state.json (see
 * desktop/src/viewState.ts) — Chromium doesn't keep localStorage of the
 * app's own app:// origin across restarts. Browser: localStorage, where the
 * live demo's guide keeps its own beside the sample repository's.
 */

import { GUIDE_KEYS, IS_GUIDE } from "./demo/links";

const desktop = window.markdownApi?.viewState;

// The theme is the same in both: it shouldn't change on the way into the guide
const SHARED_KEYS = new Set(["folio.theme"]);

const stored = (key: string) => (IS_GUIDE && !SHARED_KEYS.has(key) ? key.replace(/^folio\./, GUIDE_KEYS) : key);

export function getItem(key: string): string | null {
  if (desktop) return desktop.get(key);
  try {
    return localStorage.getItem(stored(key));
  } catch {
    return null; // Storage unavailable: callers fall back to defaults
  }
}

export function setItem(key: string, value: string): void {
  if (desktop) {
    desktop.set(key, value);
    return;
  }
  try {
    localStorage.setItem(stored(key), value);
  } catch {
    // Not remembered, but still applied
  }
}
