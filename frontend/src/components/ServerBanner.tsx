/**
 * ServerBanner — The strip above the app when a newer Folio is installed
 * than the Folio server running (docs/design/folio-server.md, Versions):
 * the server never replaces itself, so the user restarts it. Shown once
 * per newer version; closing it keeps the server as it is.
 */

import { useEffect, useState } from "react";
import type { FolioServerApi } from "../desktop";
import styles from "./ServerBanner.module.css";

export interface ServerBannerProps {
  server: FolioServerApi;
  /** A browser tab: it ends with the server, and a new one comes from /folio:open. */
  browser: boolean;
  /** Under macOS's traffic lights (the desktop's inset title bar): room for them, and the window drags by it. */
  inset: boolean;
}

export default function ServerBanner({ server, browser, inset }: ServerBannerProps): React.ReactElement | null {
  const [newer, setNewer] = useState<string | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    server.newer().then(
      (version) => {
        if (live && version !== null) setNewer(version);
      },
      () => {
        // An older server has no such route: nothing to say
      },
    );
    const off = server.onNewer(setNewer);
    return () => {
      live = false;
      off();
    };
  }, [server]);

  if (newer === null || closed === newer) return null;

  const restart = () => {
    setRestarting(true);
    setError(null);
    // The desktop window loads again on the new server; a tab says it expired
    server.restart().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : String(err));
      setRestarting(false);
    });
  };

  return (
    <div className={`${styles.banner} ${inset ? styles.inset : ""}`} role="region" aria-label="A newer Folio is installed">
      <span className={styles.text}>
        {error ??
          `A newer Folio (${newer}) is installed than the Folio server running. Restart the server to use it${
            browser ? ": this tab closes, and /folio:open in your agent opens a new one." : "."
          }`}
      </span>
      <span className={styles.actions}>
        <button type="button" className={styles.action} onClick={restart} disabled={restarting}>
          {restarting ? "Restarting…" : "Restart Folio Server"}
        </button>
        <button type="button" className={styles.close} onClick={() => setClosed(newer)} aria-label="Close" title="Close">
          ×
        </button>
      </span>
    </div>
  );
}
