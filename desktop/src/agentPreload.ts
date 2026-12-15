/**
 * agentPreload.ts — The agent panel's bridge (`window.agentApi`), for its
 * own view only (agentPanel.ts). The document view's preload has none of
 * these channels, so a page showing Markdown can't reach the terminal.
 *
 * Runs sandboxed, so it may only import `electron`. See
 * frontend/src/agent/main.ts for the consumer.
 */

import { contextBridge, ipcRenderer } from "electron";
import type { IpcRendererEvent } from "electron";

function subscribe<T>(channel: string, callback: (value: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, value: T) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld("agentApi", {
  ready: (cols: number, rows: number) => ipcRenderer.send("agent:ready", cols, rows),
  input: (data: string) => ipcRenderer.send("agent:input", data),
  resize: (cols: number, rows: number) => ipcRenderer.send("agent:resize", cols, rows),
  restart: () => ipcRenderer.send("agent:restart"),
  startReviewLoop: () => ipcRenderer.send("agent:start-review-loop"),
  endLoop: () => ipcRenderer.send("agent:end-loop"),
  copySetup: (what: "marketplace" | "install" | "rule") => ipcRenderer.send("agent:copy-setup", what),
  hide: () => ipcRenderer.send("agent:hide"),
  folderMenu: (x: number, y: number) => ipcRenderer.send("agent:folder-menu", x, y),
  setHeight: (height: number) => ipcRenderer.send("agent:height", height),
  setWidth: (width: number) => ipcRenderer.send("agent:width", width),
  setPosition: (position: "bottom" | "right") => ipcRenderer.send("agent:position", position),
  showMessages: () => ipcRenderer.send("agent:show-messages"),
  onMessagesNews: (callback: (news: boolean) => void) => subscribe("agent:messages-news", callback),
  onData: (callback: (data: string) => void) => subscribe("agent:data", callback),
  onExit: (callback: (exit: { code: number; missing: { program: string; installUrl: string | null } | null }) => void) =>
    subscribe("agent:exit", callback),
  onInfo: (callback: (info: { title: string; folder: string; narrowed: boolean; reviewLoop: string | null }) => void) =>
    subscribe("agent:info", callback),
  onLoop: (callback: (state: "off" | "waiting" | "working") => void) => subscribe("agent:loop", callback),
  onSetup: (callback: (setup: { claude: boolean; plugin: boolean; waitAllowed: boolean; restart: boolean }) => void) =>
    subscribe("agent:setup", callback),
  onFocus: (callback: () => void) => subscribe("agent:focus", callback),
  onClear: (callback: () => void) => subscribe("agent:clear", callback),
  onPlace: (callback: (place: { position: "bottom" | "right"; rightFits: boolean }) => void) => subscribe("agent:place", callback),
});
