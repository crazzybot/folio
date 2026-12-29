/**
 * DemoBanner — The strip above the live demo (`vite build --mode demo`):
 * says it's a sample repository (with a review round whose agent replies
 * are simulated, and a real agent only in the desktop app), links to the
 * docs and back to the download,
 * and resets the demo to how a first visit finds it.
 */

import { resetDemoData } from "../api";
import { DOCS } from "../demo/links";
import styles from "./DemoBanner.module.css";

// The product site, one level up from the demo (…/folio/demo/ → …/folio/)
const SITE = "../";
// The site's own key in the same origin: not the demo's to clear
const SITE_KEYS = new Set(["folio.latestRelease"]);

/** Back to a first visit: the original documents, the seed marks, default view settings, the README. */
async function resetDemo(): Promise<void> {
  if (!window.confirm("Reset the demo? Your highlights, notes and bookmarks will be removed.")) return;
  await resetDemoData();
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const key of keys) {
      if (key?.startsWith("folio.") && !SITE_KEYS.has(key)) localStorage.removeItem(key);
    }
  } catch {
    // Storage unavailable: nothing was kept there
  }
  window.location.replace(window.location.pathname + window.location.search);
}

export default function DemoBanner(): React.ReactElement {
  return (
    <div className={styles.banner} role="note">
      <span className={styles.label}>Demo</span>
      <span className={styles.text}>
        A sample repository, one review round in. Claude Code's replies are simulated: a real agent needs the desktop app.
        Your notes stay in this browser.
      </span>
      <span className={styles.actions}>
        <button type="button" className={styles.link} onClick={() => void resetDemo()}>
          Reset demo
        </button>
        <a className={styles.docs} href={DOCS}>
          How it works
        </a>
        <a className={styles.download} href={SITE}>
          Download Folio
        </a>
      </span>
    </div>
  );
}
