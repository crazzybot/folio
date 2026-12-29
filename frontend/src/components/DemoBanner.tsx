/**
 * DemoBanner — The strip above the live demo (`vite build --mode demo`):
 * says it's a sample repository (whose agent is simulated, and a real one
 * only in the desktop app), links to the
 * docs and back to the download,
 * and resets the demo to how a first visit finds it.
 */

import { resetDemoData } from "../api";
import { DOCS, GUIDE_LINK, HAS_GUIDE, IS_GUIDE, keysToReset, SAMPLE_LINK } from "../demo/links";
import styles from "./DemoBanner.module.css";

// The product site, one level up from the demo (…/folio/demo/ → …/folio/)
const SITE = "../";

/**
 * Back to a first visit of the workspace shown, the sample repository or the
 * guide's: the original documents, the seed marks, default view settings, the
 * README. The other keeps its own.
 */
async function resetDemo(): Promise<void> {
  if (!window.confirm("Reset the demo? Your highlights, notes and bookmarks will be removed.")) return;
  await resetDemoData();
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((key) => key !== null);
    for (const key of keysToReset(keys, IS_GUIDE)) localStorage.removeItem(key);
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
        {IS_GUIDE
          ? "A sample project that starts from an idea. Its agent is simulated; a real one needs the desktop app."
          : "A sample repository, one review round in. Send your notes and a simulated agent answers; a real one needs the desktop app."}{" "}
        Your notes stay in this browser.
      </span>
      <span className={styles.actions}>
        {HAS_GUIDE && (
          <a className={IS_GUIDE ? styles.docs : styles.download} href={IS_GUIDE ? SAMPLE_LINK : GUIDE_LINK}>
            {IS_GUIDE ? "Browse the sample repository" : "Build a sample app"}
          </a>
        )}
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
