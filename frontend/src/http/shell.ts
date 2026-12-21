/**
 * shell.ts — The desktop app's page over the Folio server
 * (docs/design/folio-server.md, The desktop app). The page stays the app's
 * own files (`app://bundle`), and its data comes from the server's API with
 * its workspace's token, as a tab's does; the rest of the API (the agent
 * panel, menus, dialogs, the editor, settings, Stored data) is the
 * preload's, which only the app's own pages get.
 */

import type { ServerWorkspace } from "../desktop";
import { apiClient } from "./client";
import { EventStream } from "./events";
import { serverData } from "./httpApi";
import type { ServerData } from "./httpApi";

type DesktopApi = NonNullable<Window["markdownApi"]>;

/** The shell's API with its data calls replaced by the server's. */
export function withServerData(shell: DesktopApi, data: ServerData): DesktopApi {
  return {
    ...shell,
    listDocuments: data.listDocuments,
    getDocumentContent: data.getDocumentContent,
    searchDocuments: data.searchDocuments,
    listAttachments: data.listAttachments,
    marks: data.marks,
    reads: data.reads,
    git: { ...shell.git, ...data.git },
    agents: { ...shell.agents, ...data.agents },
    // Removing keeps the shell's native confirm dialog
    requests: { ...shell.requests, ...data.requests },
  };
}

/** The page's API over the server's workspace, with its event stream. */
export function shellOverServer(shell: DesktopApi, server: ServerWorkspace): { api: DesktopApi; events: EventStream } {
  const client = apiClient({ id: server.id, token: server.token, base: "" }, undefined, server.origin);
  const events = new EventStream(client);
  return { api: withServerData(shell, serverData(client, events)), events };
}
