import React, { useEffect, useId, useRef } from "react";
import { replyTime } from "../threads";
import { codeText, decisionsText, documentsWithTicks, hasChanges, tickedTasks } from "../round";
import type { Decisions } from "../round";
import type { AgentSession, WorkRound } from "../types";
import styles from "./RoundDialog.module.css";

interface RoundDialogProps {
  /** The round; undefined while it's read, null when the repository is gone. */
  round: WorkRound | null | undefined;
  decisions: Decisions;
  /** The session Commit this round asks; null: the request is copied. */
  agent: AgentSession | null;
  /** The editor Open in… names; null: the folder opens in the file manager. */
  editor: string | null;
  onCommit: () => void;
  onCopy: () => void;
  onOpenInEditor: () => void;
  /** Open a document of the round, by its workspace location. */
  onOpenDocument: (location: string) => void;
  onClose: () => void;
  /** The last Commit this round's state: "Asked Claude Code to commit · Committed abc123" (request-answers.md). */
  lastRequest?: string | null;
  /** Open that request in Messages. */
  onOpenRequest?: (() => void) | undefined;
}

/**
 * This round (docs/design/round-summary.md): what's not committed yet, in
 * the documents' terms, with the code as counts only, and the request that
 * asks the agent to commit it.
 */
export default function RoundDialog({
  round,
  decisions,
  agent,
  editor,
  onCommit,
  onCopy,
  onOpenInEditor,
  onOpenDocument,
  onClose,
  lastRequest = null,
  onOpenRequest,
}: RoundDialogProps): React.ReactElement {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const changes = round !== undefined && round !== null && hasChanges(round);

  // Focus the dialog, and give focus back to what was focused on close
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => opener?.focus();
  }, []);
  // The primary button, once there's something to commit
  useEffect(() => {
    if (changes) primaryRef.current?.focus();
  }, [changes]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const ticked = round ? tickedTasks(round.documents) : 0;
  const withTicks = round ? documentsWithTicks(round.documents) : [];

  return (
    <div className={styles.backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <header className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            This round{round?.branch ? <span className={styles.subject}> on {round.branch}</span> : null}
          </h2>
          <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Close" title="Close (Escape)">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" strokeWidth="1.3" />
            </svg>
          </button>
        </header>

        <div className={styles.body}>
          {round === undefined ? (
            <p className={styles.since}>Reading the changes…</p>
          ) : round === null ? (
            <p className={styles.since}>This repository isn't in the workspace any more.</p>
          ) : (
            <>
              <p className={styles.since}>
                {round.since === null
                  ? "Nothing is committed yet on this branch."
                  : `Since the last commit, “${round.since.subject}” · ${replyTime(round.since.date)}`}
              </p>
              {!changes ? (
                <p className={styles.empty}>Nothing to commit: there are no changes since the last commit.</p>
              ) : (
                <dl className={styles.rows}>
                  <dt>Tasks</dt>
                  <dd>
                    {ticked === 0 ? "None ticked" : `${ticked} ticked`}
                    {withTicks.map((doc) => (
                      <button key={doc.location} type="button" className={styles.docRow} onClick={() => onOpenDocument(doc.location)}>
                        <span className={styles.docName}>{doc.location}</span>
                        <span className={`${styles.count} ${doc.tasks !== null && doc.tasks.done === doc.tasks.total ? styles.countDone : ""}`}>
                          {doc.tasks?.done} of {doc.tasks?.total} tasks
                        </span>
                      </button>
                    ))}
                  </dd>
                  <dt>Documents</dt>
                  <dd>
                    {round.documents.length === 0 ? "None" : `${round.documents.length} changed`}
                    {round.documents.map((doc) => (
                      <button key={doc.location} type="button" className={styles.docRow} onClick={() => onOpenDocument(doc.location)}>
                        <span
                          className={`${styles.letter} ${doc.status === "A" ? styles.letterAdded : ""}`}
                          title={doc.status === "A" ? "Added" : "Modified"}
                        >
                          {doc.status}
                        </span>
                        <span className={styles.docName}>{doc.location}</span>
                      </button>
                    ))}
                  </dd>
                  <dt>Decisions</dt>
                  <dd>{decisionsText(decisions)}</dd>
                  <dt>Code</dt>
                  <dd className={styles.code}>
                    <span>{codeText(round.code)}</span>
                    <button type="button" className={styles.secondaryBtn} onClick={onOpenInEditor}>
                      {editor === null ? "Open Folder" : `Open in ${editor}`}
                    </button>
                  </dd>
                </dl>
              )}
            </>
          )}
        </div>

        {lastRequest !== null && (
          <p className={styles.lastRequest}>
            {onOpenRequest === undefined ? (
              lastRequest
            ) : (
              <button type="button" className={styles.requestLink} onClick={onOpenRequest} title="Open it in Messages">
                {lastRequest}
              </button>
            )}
          </p>
        )}
        <footer className={styles.footer}>
          {agent === null && <span className={styles.hint}>No agent is in a review loop here: copy the request to give it one.</span>}
          {agent !== null && (
            <button type="button" className={styles.secondaryBtn} disabled={!changes} onClick={onCopy}>
              Copy Request
            </button>
          )}
          <button
            ref={primaryRef}
            type="button"
            className={styles.primaryBtn}
            disabled={!changes}
            onClick={agent === null ? onCopy : onCommit}
            title={agent === null ? "Copy the request to commit, for an agent" : `Ask ${agent.client} to commit these changes`}
          >
            {agent === null ? "Copy Request" : "Commit this round"}
          </button>
        </footer>
      </div>
    </div>
  );
}
