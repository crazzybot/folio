/**
 * EmptyWorkspace — What the document area shows when the open folder has no
 * documents yet: usually a new project. Folio lists documents as soon as
 * they're written, so the next step is to ask the agent to write the first
 * one. The page can't type into the agent's session (desktop/src/agentPanel.ts),
 * so Start with Claude Code copies the request and shows the panel, as the
 * review loop's command does.
 */

import { useState } from "react";
import styles from "./EmptyWorkspace.module.css";

/** The request the user finishes: /folio:draft writes a document first. */
export const STARTER_PROMPT = "/folio:draft Create a new project: ";

interface EmptyWorkspaceProps {
  /** Shows the agent panel; absent where there's none (the live demo). */
  onShowAgent?: (() => Promise<void>) | undefined;
}

export default function EmptyWorkspace({ onShowAgent }: EmptyWorkspaceProps): React.ReactElement {
  const [copied, setCopied] = useState<boolean | null>(null);

  const start = async () => {
    const wrote = await navigator.clipboard.writeText(STARTER_PROMPT).then(
      () => true,
      () => false,
    );
    setCopied(wrote);
    await onShowAgent?.();
  };

  return (
    <div className={styles.empty}>
      <h2 className={styles.title}>No documents yet</h2>
      <p className={styles.text}>Folio shows them here as soon as they're written.</p>
      {onShowAgent !== undefined && (
        <>
          <button type="button" className={styles.start} onClick={() => void start()}>
            Start with Claude Code
          </button>
          <p className={styles.hint} aria-live="polite">
            {copied === true ? (
              <>
                Copied <code>{STARTER_PROMPT.trim()}</code>: paste it in the agent panel and finish the sentence.
              </>
            ) : copied === false ? (
              <>
                Type <code>{STARTER_PROMPT.trim()}</code> in the agent panel and finish the sentence.
              </>
            ) : (
              <>Opens the agent panel with a request to draft the project's first document.</>
            )}
          </p>
        </>
      )}
    </div>
  );
}
