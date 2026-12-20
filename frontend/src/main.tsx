/**
 * main.tsx — The page's entry. In a browser tab served by the Folio server
 * (http/), the desktop preload's API is put in place over HTTP first: the
 * app's modules read `window.markdownApi` as they load, so they're loaded
 * after it.
 */

import { tab } from "./http/tab";
import "./index.css";

async function start(): Promise<void> {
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
