/**
 * GuidePanel.tsx — The live demo's guide (`?guide`, docs/design/live-demo.md),
 * beside the document: the steps from an idea to an app that runs, what to
 * do at this one, and how the same step goes on the visitor's own project. A
 * step ends when the visitor did it in Folio itself, so there's no Next.
 *
 * Closed, or on a narrow window, it's a strip along the bottom that opens
 * over the document.
 */

import { useEffect, useId, useRef, useState } from "react";
import { fetchGuide, onWorkspaceChange, runGuide, skipGuide } from "../api";
import { CHANGE_STEP, PROJECT_STEP, RUN_STEP, stepAt, type GuideMessage, type GuideState } from "../demo/guide";
import { DOCS } from "../demo/links";
import { useGuideRan } from "../readerPrefs";
import { replyTime } from "../threads";
import AgentProgressLine from "./AgentProgressLine";
import styles from "./GuidePanel.module.css";
import MessageText from "./MessageText";
import messagesStyles from "./MessagesPanel.module.css";

// The product site, one level up from the demo, as in DemoBanner
const SITE = "../";
const LOOP_DOCS = `${DOCS}guide/draft-plan-implement`;
// The spec's headings (demo/guide/stages/): its tasks, and where the change's note goes
const PLAN = "plan";
const INPUT = "input";

interface GuidePanelProps {
  /** Too narrow for a column beside the document. */
  narrow: boolean;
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

/** A command to type in the visitor's own agent. */
function Command({ text }: { text: string }): React.ReactElement {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.command}>
      <code>{text}</code>
      <button
        type="button"
        className={styles.link}
        aria-label={`Copy ${text}`}
        onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => undefined)}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export default function GuidePanel({ narrow, open, onOpenChange, onOpenDocument }: GuidePanelProps): React.ReactElement | null {
  const guide = useGuide();
  const [ran, setRan] = useGuideRan();
  const [showsApp, setShowsApp] = useState(false);
  const bodyId = useId();
  const at = guide === null ? null : stepAt(guide.stage, ran);

  const bodyRef = useRef<HTMLDivElement>(null);
  const shownStep = useRef<number | null>(null);
  useEffect(() => {
    if (at === null || shownStep.current === at) return;
    const reached = shownStep.current !== null;
    shownStep.current = at;
    if (!reached) return;
    bodyRef.current?.scrollTo?.({ top: 0 });
    // Closed over a narrow window to see the document: what to do next is worth a look
    if (narrow) onOpenChange(true);
  }, [at, narrow, onOpenChange]);

  if (guide === null || at === null) return null;
  const { steps, running } = guide;
  const step = steps[at];
  if (step === undefined) return null;

  const openSpec = () =>
    fetchGuide().then((state) => {
      if (state?.docId != null) onOpenDocument(state.docId, null);
    });
  /** `anchorId`: the part of the spec the step changes. `fromMessages`: the panel stays open, as the answer comes in it. */
  const run = async (anchorId: string | null, fromMessages = false) => {
    if (narrow && !fromMessages) onOpenChange(false);
    if (guide.docId !== null) {
      onOpenDocument(guide.docId, anchorId);
      await runGuide(fromMessages);
      return;
    }
    await runGuide();
    await openSpec();
  };
  const skip = async () => {
    // Opening the app changes no document
    if (at === RUN_STEP) {
      setRan(true);
      return;
    }
    await skipGuide();
    await openSpec();
  };
  const openApp = () => setShowsApp(true);

  return (
    <aside className={`${styles.panel} ${narrow || !open ? styles.strip : ""}`} aria-label="Guide">
      <header className={styles.header}>
        <h2 className={styles.title}>Build a sample app</h2>
        <span className={styles.progress} role="status">
          Step {at + 1} of {steps.length}: {step.title}
        </span>
        <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={bodyId} onClick={() => onOpenChange(!open)}>
          {open ? "Hide guide" : "Show guide"}
        </button>
      </header>
      <div id={bodyId} ref={bodyRef} className={styles.body} hidden={!open}>
        {at === 0 && <p className={styles.intro}>From an idea to an app that runs, in about five minutes. Leave whenever you like: your place is kept.</p>}
        <ol className={styles.steps}>
          {steps.map(({ title, text, command, message, commands, yours }, i) => (
            <li key={title} className={i < at ? styles.done : i === at ? styles.current : styles.later} aria-current={i === at ? "step" : undefined}>
              <span className={styles.stepTitle}>
                {title}
                {i < at && <span className={styles.srOnly}> (done)</span>}
              </span>
              {i === at && (
                <div className={styles.step}>
                  {/* The answer comes as the build ends, which is the next step */}
                  {at === RUN_STEP && guide.message !== null && <Messages message={guide.message} />}
                  <MessageText text={text} />
                  {command !== undefined && guide.message === null && (
                    <Prompt running={running} action="Run" onRun={() => void run(at === 0 ? null : PLAN)}>
                      <code>{command}</code>
                    </Prompt>
                  )}
                  {message !== undefined &&
                    (guide.message !== null ? (
                      <Messages message={guide.message} />
                    ) : (
                      !running && (
                        <Messages>
                          <p className={styles.draft}>{message}</p>
                          <button type="button" className={styles.primary} onClick={() => void run(PLAN, true)}>
                            Send
                          </button>
                          <span className={styles.simulated}>Simulated, with the message written for you</span>
                        </Messages>
                      )
                    ))}
                  {at === CHANGE_STEP && (
                    <Prompt running={running} action="Send" onRun={() => void run(INPUT)}>
                      <q>{guide.note}</q>
                    </Prompt>
                  )}
                  {at === RUN_STEP && (
                    <button type="button" className={styles.primary} onClick={openApp}>
                      Open the app
                    </button>
                  )}
                  {commands !== undefined && (
                    <div className={styles.commands}>
                      {commands.map((line) => (
                        <Command key={line} text={line} />
                      ))}
                    </div>
                  )}
                  {at === PROJECT_STEP ? (
                    <>
                      <MessageText text={yours} />
                      <div className={styles.actions}>
                        <a className={styles.primary} href={SITE}>
                          Download Folio
                        </a>
                        <a className={styles.link} href={LOOP_DOCS}>
                          Read the docs
                        </a>
                        <button type="button" className={styles.link} onClick={openApp}>
                          Open the app, with its tip
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className={styles.yours}>
                        <span className={styles.yoursLabel}>On your own project</span>
                        <MessageText text={yours} />
                      </div>
                      <button type="button" className={styles.link} onClick={() => void skip()}>
                        Skip this step
                      </button>
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      </div>
      {showsApp && (
        <AppDialog
          address={guide.app}
          onClose={() => {
            setShowsApp(false);
            // Once it's closed: the panel goes on behind it otherwise
            setRan(true);
          }}
        />
      )}
    </aside>
  );
}

/** What the step gives the agent, ready to go: nothing to type, as no model would read it. */
function Prompt({ running, action, onRun, children }: { running: boolean; action: string; onRun: () => void; children: React.ReactNode }): React.ReactElement {
  return (
    <div className={styles.prompt}>
      {children}
      <button type="button" className={styles.primary} disabled={running} onClick={onRun}>
        {running ? "Working…" : action}
      </button>
      <span className={styles.simulated}>{running ? "Claude Code (demo) is on it" : "Simulated: no model runs in this demo"}</span>
    </div>
  );
}

/** Messages as the app shows it, with the one message the step has: what was sent and its answer, or the message to send. */
function Messages({ message, children }: { message?: GuideMessage; children?: React.ReactNode }): React.ReactElement {
  return (
    <section className={styles.messages} aria-label="Messages (simulated)">
      <h3 className={styles.messagesTitle}>Messages</h3>
      {message !== undefined && (
        <>
          <div className={`${messagesStyles.bubble} ${messagesStyles.mine}`}>
            <div className={messagesStyles.byline}>
              <span className={messagesStyles.author}>You</span>
              <span>· {replyTime(message.at)}</span>
            </div>
            <MessageText text={message.text} />
          </div>
          {message.answer === null ? (
            <AgentProgressLine stage="working" text={message.progress} />
          ) : (
            <div className={messagesStyles.bubble}>
              <div className={messagesStyles.byline}>
                <span className={messagesStyles.author}>Claude Code (demo)</span>
                <span>· {replyTime(message.answer.at)}</span>
              </div>
              <MessageText text={message.answer.text} />
            </div>
          )}
        </>
      )}
      {children !== undefined && <div className={styles.compose}>{children}</div>}
    </section>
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
