/**
 * open.ts — `/folio:open` (the folio_open tool): the session's workspace in
 * Folio. In the desktop app when it's running and connected to the Folio
 * server (told by an event), or installed (~/.folio/desktop.json,
 * core/src/desktopApp.ts), else in a browser tab served by the Folio
 * server, else the tab's link to open by hand. A tab already open on the
 * workspace asks for attention instead of a second one opening
 * (docs/design/folio-server.md).
 */

import { spawn } from "node:child_process";
import { openInDesktopApp, readDesktopApp } from "../../../core/src/desktopApp";
import type { DesktopApp } from "../../../core/src/desktopApp";
import { callSocket, ensureServer, findServer } from "./client";
import type { FoundServer, ServerCommand } from "./client";

export type Opened =
  /** app: null when the app was running, connected to the server, and opened it from there. */
  | { kind: "desktop"; app: DesktopApp | null }
  | { kind: "tab"; url: string }
  | { kind: "attention"; url: string }
  | { kind: "link"; url: string };

/** What opening touches, injected by the tests. */
export interface OpenDeps {
  desktopApp: () => DesktopApp | null;
  /** The server if one runs, without starting it: a desktop app connected to it opens the folder. */
  running: () => Promise<FoundServer | null>;
  openInDesktop: (app: DesktopApp, folder: string) => Promise<void>;
  server: () => Promise<FoundServer>;
  /** Open `url` in the default browser; false when there's none to open it. */
  openUrl: (url: string) => Promise<boolean>;
}

export function openDeps(dataDir: string, command: ServerCommand): OpenDeps {
  return {
    desktopApp: () => readDesktopApp(dataDir),
    running: () => findServer(dataDir),
    openInDesktop: openInDesktopApp,
    server: () => ensureServer(dataDir, command),
    openUrl: openInBrowser,
  };
}

/** Open the workspace at `root`; with `browser`, in a tab even with the desktop app installed. */
export async function openWorkspace(root: string, { browser = false }: { browser?: boolean }, deps: OpenDeps): Promise<Opened> {
  if (!browser) {
    // A desktop app connected to the server: it opens the folder in a window, or focuses the one that has it
    const running = await deps.running().catch(() => null);
    if (running !== null) {
      const told = await callSocket<{ opened?: boolean }>(running.socket, "POST", "/desktop/open", { root }).catch(() => null);
      if (told?.status === 200 && told.body.opened === true) return { kind: "desktop", app: null };
    }
  }
  const app = browser ? null : deps.desktopApp();
  if (app !== null) {
    try {
      await deps.openInDesktop(app, root);
      return { kind: "desktop", app };
    } catch {
      // The app wouldn't start: a tab instead
    }
  }
  const server = await deps.server();
  const { body } = await callSocket<{ id: string; url: string; tabs: number }>(server.socket, "POST", "/w", { root });
  if (body.tabs > 0) {
    await callSocket(server.socket, "POST", `/w/${body.id}/attention`, {});
    return { kind: "attention", url: body.url };
  }
  return (await deps.openUrl(body.url)) ? { kind: "tab", url: body.url } : { kind: "link", url: body.url };
}

/** The system's way to open a link: `open`, `xdg-open`, or Windows' URL handler. */
export function browserCommand(url: string, platform: NodeJS.Platform = process.platform): { command: string; args: string[] } {
  if (platform === "darwin") return { command: "open", args: [url] };
  // Not `start`: cmd would read the link's characters as its own
  if (platform === "win32") return { command: "rundll32", args: ["url.dll,FileProtocolHandler", url] };
  return { command: "xdg-open", args: [url] };
}

function openInBrowser(url: string): Promise<boolean> {
  const { command, args } = browserCommand(url);
  return new Promise((resolve) => {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.once("error", () => resolve(false));
    // xdg-open without a browser exits non-zero; open and rundll32 return at once
    child.once("exit", (code) => resolve(code === 0));
    child.unref();
  });
}
