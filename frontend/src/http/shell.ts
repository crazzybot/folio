/**
 * shell.ts — The desktop app's page over the Folio server
 * (docs/design/folio-server.md, The desktop app). The page stays the app's
 * own files (`app://bundle`), and its data comes from the server's API with
 * its workspace's token, as a tab's does; the rest of the API (the agent
 * panel, menus, dialogs, the editor, settings, Stored data) is the
 * preload's, which only the app's own pages get.
 */

import type { ServerWorkspace, ShellApi } from "../desktop";
import { apiClient } from "./client";
import { EventStream } from "./events";
import { serverData } from "./httpApi";
import type { ServerData } from "./httpApi";

type DesktopApi = NonNullable<Window["markdownApi"]>;

/** The shell's API with the data calls of the server's workspace. */
export function withServerData(shell: ShellApi, data: ServerData): DesktopApi {
  const { server: _pageServer, restartServer, ...own } = shell;
  return {
    ...own,
    folioServer: { ...data.folioServer, restart: restartServer },
    listDocuments: data.listDocuments,
    getDocumentContent: data.getDocumentContent,
    searchDocuments: data.searchDocuments,
    listAttachments: data.listAttachments,
    onWorkspaceChange: data.onWorkspaceChange,
    files: data.files,
    marks: data.marks,
    images: data.images,
    reads: data.reads,
    git: { ...shell.git, ...data.git },
    agents: { ...shell.agents, ...data.agents },
    // Removing keeps the shell's native confirm dialog
    requests: { ...shell.requests, ...data.requests },
  };
}

/** The page's API over the server's workspace, with its event stream. */
export function shellOverServer(shell: ShellApi, server: ServerWorkspace): { api: DesktopApi; events: EventStream } {
  const client = apiClient({ id: server.id, token: server.token, base: "" }, undefined, server.origin);
  const events = new EventStream(client);
  return { api: withServerData(shell, serverData(client, events)), events };
}

const nothingOpen = () => Promise.reject(new Error("No folder is open"));
const unsubscribed = () => () => {};

/** No folder open (the welcome page): nothing to list, and nothing to change. */
export const NO_FOLDER: ServerData = {
  listDocuments: async () => [],
  getDocumentContent: nothingOpen,
  searchDocuments: async () => [],
  listAttachments: async () => [],
  onWorkspaceChange: unsubscribed,
  files: { list: async () => [], content: nothingOpen, find: async () => ({ files: [], more: false }), onChange: unsubscribed },
  folioServer: { newer: async () => null, onNewer: unsubscribed },
  marks: {
    list: async () => ({ documents: [], missing: [] }),
    addHighlight: nothingOpen,
    updateHighlight: nothingOpen,
    deleteHighlight: nothingOpen,
    addBookmark: nothingOpen,
    deleteBookmark: nothingOpen,
    setNote: nothingOpen,
    deleteNote: nothingOpen,
    relink: nothingOpen,
    forget: nothingOpen,
    send: nothingOpen,
    unsend: nothingOpen,
    reply: nothingOpen,
    editReply: nothingOpen,
    deleteReply: nothingOpen,
    markSeen: nothingOpen,
    onChange: unsubscribed,
  },
  images: { add: nothingOpen, read: nothingOpen },
  reads: {
    list: async () => [],
    mark: nothingOpen,
    unmark: nothingOpen,
    snapshot: async () => null,
    markFolder: nothingOpen,
    onChange: unsubscribed,
  },
  git: { state: async () => null, lastCommit: async () => null, round: async () => null, onChange: unsubscribed },
  agents: { list: async () => [], onChange: unsubscribed },
  requests: { list: async () => [], send: nothingOpen, seen: async () => {}, onChange: unsubscribed },
};

export const UNAVAILABLE_TITLE = "Folio couldn't start its server";
export const TOO_OLD_TITLE = "The Folio server running is older than this app";

/**
 * The window without a server: why, and Try Again, which loads the page
 * again (the app starts the server for it). A server too old for the app
 * is still running, so trying again can't help: Restart Folio Server.
 */
export function showServerUnavailable(
  message: string,
  tooOld = false,
  restart: () => Promise<void> = () => Promise.resolve(),
  root: HTMLElement | null = document.getElementById("root"),
): void {
  if (root === null) return;
  const box = document.createElement("main");
  box.className = "tab-refused";
  const title = document.createElement("h1");
  title.textContent = tooOld ? TOO_OLD_TITLE : UNAVAILABLE_TITLE;
  const text = document.createElement("p");
  text.textContent = message;
  const button = document.createElement("button");
  button.type = "button";
  if (tooOld) {
    button.textContent = "Restart Folio Server";
    button.addEventListener("click", () => {
      button.disabled = true;
      restart().then(
        () => window.location.reload(),
        (err: unknown) => {
          text.textContent = err instanceof Error ? err.message : String(err);
          button.disabled = false;
        },
      );
    });
  } else {
    button.textContent = "Try Again";
    button.addEventListener("click", () => window.location.reload());
  }
  box.append(title, text, button);
  root.replaceChildren(box);
  document.title = "Folio";
}
