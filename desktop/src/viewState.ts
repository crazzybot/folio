/**
 * viewState.ts — The desktop app's view preferences, in view-state.json in
 * its data folder (packages/core/src/viewState.ts). The page loads them
 * once at startup, synchronously, through preload.ts.
 */

import { app } from "electron";
import path from "node:path";
import { ViewState } from "../../packages/core/src/viewState";

let state: ViewState | null = null;

function viewState(): ViewState {
  state ??= new ViewState(path.join(app.getPath("userData"), "view-state.json"));
  return state;
}

export function loadViewState(): void {
  viewState().load();
}

/** All values, for the page to read at startup. */
export function viewStateSnapshot(): Record<string, string> {
  return viewState().snapshot();
}

/** Store one value (ignored if it's not a short string key and string value). */
export function setViewState(key: unknown, value: unknown): void {
  viewState().set(key, value);
}

/** Write pending changes now (also called on quit). */
export function saveViewState(): void {
  viewState().save();
}

/** Whether a change is still waiting to be written. */
export function hasPendingViewState(): boolean {
  return viewState().pending;
}
