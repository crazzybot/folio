/**
 * main.tsx — The page's entry. In the desktop app, the preload's API
 * (window.folioShell) becomes window.markdownApi, its data over the Folio
 * server's API when there is one (http/shell.ts). In a browser tab served by the Folio server
 * (http/), the desktop preload's API is put in place over HTTP first: the
 * app's modules read `window.markdownApi` as they load, so they're loaded
 * after it.
 */

import { tab } from "./http/tab";
import "./index.css";

async function start(): Promise<void> {
  // The desktop app: its preload's API, with the data from the Folio server
  const shell = window.folioShell;
  if (shell !== undefined) {
    const { NO_FOLDER, shellOverServer, showServerUnavailable, withServerData } = await import("./http/shell");
    const server = await shell
      .server()
      .catch((err: unknown) => ({ kind: "unavailable" as const, message: err instanceof Error ? err.message : String(err), tooOld: false }));
    if (server.kind === "unavailable") {
      showServerUnavailable(server.message, server.tooOld, () => shell.restartServer());
      return;
    }
    if (server.kind === "none") window.markdownApi = withServerData(shell, NO_FOLDER);
    else {
      const loaded = shellOverServer(shell, server);
      window.markdownApi = loaded.api;
      // The server restarted: the app loads the page again, with the new one
      loaded.events.onRefused = () => {};
    }
  }
  if (tab !== null && window.markdownApi === undefined) {
    const { loadHttpApi } = await import("./http/httpApi");
    const loaded = await loadHttpApi(tab);
    if (loaded === null) {
      const { showTabRefused } = await import("./http/refused");
      showTabRefused();
      return;
    }
    window.markdownApi = loaded.api;
    // The server restarted (its tokens are new) or closed the folder: a new link is needed
    loaded.events.onRefused = () => {
      void import("./http/refused").then(({ showTabRefused }) => showTabRefused());
    };
    // `/folio:open` again on this folder: this tab, rather than a second one
    const { clearTitle, markTitle } = await import("./http/attention");
    loaded.events.on("workspace:attention", () => {
      window.focus();
      markTitle(document, "open");
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) clearTitle(document);
    });
  }
  const { render } = await import("./render");
  render(tab?.base);
}

void start();
