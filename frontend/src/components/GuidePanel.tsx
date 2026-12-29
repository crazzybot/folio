/**
 * GuidePanel.tsx — The live demo's guide (`?guide`, docs/design/live-demo.md),
 * beside the document: the steps from an idea to an app that runs, what to
 * do at this one, and how the same step goes on the visitor's own project. A
 * step ends when the visitor did it in Folio itself, so there's no Next.
 *
 * Closed, or on a narrow window, it's a strip along the bottom that opens
 * over the document.
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { fetchGuide, onWorkspaceChange, runGuide, skipGuide } from "../api";
import type { GuideState } from "../demo/guide";
import { DOCS } from "../demo/links";
import { useGuideRan } from "../readerPrefs";
import styles from "./GuidePanel.module.css";
import MessageText from "./MessageText";

// The product site, one level up from the demo, as in DemoBanner
const SITE = "../";
// The heading of the spec's tasks (demo/guide/stages/)
const PLAN = "plan";

interface GuidePanelProps {
  /** Along the bottom, not a column beside the document: closed, or the window is too narrow for one. */
  strip: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenDocument: (id: string, anchorId: string | null) => void;
}

/** Where the guide is, kept up to date; null until it's loaded. */
function useGuide(): GuideState | null {
  const [guide, setGuide] = useState<GuideState | null>(null);
  useEffect(() => {
    // Only the latest: an older one can finish late
    let generation = 0;
    const load = () => {
      const current = ++generation;
      fetchGuide().then(
        (state) => {
          if (current === generation) setGuide(state);
        },
        () => {}, // The document list says that the demo didn't load
      );
    };
    load();
    const unsubscribe = onWorkspaceChange(load);
    return () => {
      generation++;
      unsubscribe();
    };
  }, []);
  return guide;
}

export default function GuidePanel({ strip, open, onOpenChange, onOpenDocument }: GuidePanelProps): React.ReactElement | null {
  const guide = useGuide();
  const [ran, setRan] = useGuideRan();
  const [showsApp, setShowsApp] = useState(false);
  const bodyId = useId();

  // At the start and at each step reached, the top of the step
  const bodyRef = useRef<HTMLDivElement>(null);
  const stage = guide?.stage ?? 0;
  useEffect(() => {
    bodyRef.current?.scrollTo?.({ top: 0 });
  }, [stage]);

  const closeApp = useCallback(() => setShowsApp(false), []);
  if (guide === null) return null;
  const { steps, running } = guide;
  // The last step's result isn't a document: it's done once the app was opened
  const at = Math.min(stage, steps.length - 1);
  const last = at === steps.length - 1;
  const finished = last && ran;
  const step = steps[at];
  if (step === undefined) return null;

  const openSpec = () =>
    fetchGuide().then((state) => {
      if (state?.docId != null) onOpenDocument(state.docId, null);
    });
  const run = async () => {
    // Building ticks the plan's tasks: they're worth watching
    if (guide.docId !== null) {
      onOpenDocument(guide.docId, PLAN);
      await runGuide();
      return;
    }
    await runGuide();
    await openSpec();
  };
  const skip = async () => {
    if (last) {
      setRan(true);
      return;
    }
    await skipGuide();
    await openSpec();
  };
  const openApp = () => {
    setRan(true);
    setShowsApp(true);
  };

  const progress = finished ? "Done" : `Step ${at + 1} of ${steps.length}: ${step.title}`;
  return (
    <aside className={`${styles.panel} ${strip ? styles.strip : ""}`} aria-label="Guide">
      <header className={styles.header}>
        <h2 className={styles.title}>Build a sample app</h2>
        <span className={styles.progress} role="status">
          {progress}
        </span>
        <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={bodyId} onClick={() => onOpenChange(!open)}>
          {open ? "Hide guide" : "Show guide"}
        </button>
      </header>
      <div id={bodyId} ref={bodyRef} className={styles.body} hidden={!open}>
        {stage === 0 && <p className={styles.intro}>From an idea to an app that runs, in about five minutes. Leave whenever you like: your place is kept.</p>}
        <ol className={styles.steps}>
          {steps.map(({ title, text, command, yours }, i) => {
            const done = i < at || finished;
            const current = i === at && !finished;
            return (
              <li key={title} className={done ? styles.done : current ? styles.current : styles.later} aria-current={current ? "step" : undefined}>
                <span className={styles.stepTitle}>
                  {title}
                  {done && <span className={styles.srOnly}> (done)</span>}
                </span>
                {current && (
                  <div className={styles.step}>
                    <MessageText text={text} />
                    {command !== undefined && (
                      <div className={styles.prompt}>
                        <code>{command}</code>
                        <button type="button" className={styles.primary} disabled={running} onClick={() => void run()}>
                          {running ? "Running…" : "Run"}
                        </button>
                        <span className={styles.simulated}>{running ? "Claude Code (demo) is working on it" : "Simulated: no model runs in this demo"}</span>
                      </div>
                    )}
                    {last && (
                      <button type="button" className={styles.primary} onClick={openApp}>
                        Open the app
                      </button>
                    )}
                    <div className={styles.yours}>
                      <span className={styles.yoursLabel}>On your own project</span>
                      <MessageText text={yours} />
                    </div>
                    <button type="button" className={styles.link} onClick={() => void skip()}>
                      Skip this step
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        {finished && (
          <div className={styles.finished}>
            <MessageText text={guide.finished} />
            <div className={styles.actions}>
              <a className={styles.primary} href={SITE}>
                Download Folio
              </a>
              <button type="button" className={styles.link} onClick={openApp}>
                Open the app again
              </button>
              <a className={styles.link} href={DOCS}>
                Read the docs
              </a>
            </div>
          </div>
        )}
      </div>
      {showsApp && <AppDialog address={guide.app} onClose={closeApp} />}
    </aside>
  );
}

/** The app that was built, running apart from the demo: its frame can't reach the page or its storage. */
function AppDialog({ address, onClose }: { address: string; onClose: () => void }): React.ReactElement {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog?.open === false) dialog.showModal();
  }, []);
  return (
    <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={titleId} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <header className={styles.dialogHeader}>
        <h2 id={titleId} className={styles.title}>
          The app you built
        </h2>
        <button type="button" className={styles.toggle} onClick={onClose}>
          Close
        </button>
      </header>
      <iframe className={styles.frame} src={address} title="Split" sandbox="allow-scripts" />
    </dialog>
  );
}
