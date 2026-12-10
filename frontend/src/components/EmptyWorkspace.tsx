/**
 * EmptyWorkspace — What the document area shows when the open folder has no
 * documents yet: usually a new project. Folio lists documents as soon as
 * they're written, so the next step is to ask the agent to write the first
 * one. The page can't type into the agent's session (desktop/src/agentPanel.ts),
 * so each command under Start with Claude Code copies its request and shows
 * the panel, as the review loop's command does.
 */

import { useState } from "react";
import styles from "./EmptyWorkspace.module.css";

/** The requests the user finishes: both skills write a document first. */
export const STARTER_COMMANDS = [
  {
    prompt: "/folio:draft Create a new project: ",
    description: "Write the specs first, for you to review before anything is built.",
  },
  {
    prompt: "/folio:build Create a new project: ",
    description: "Build it, and write the specs as it goes.",
  },
] as const;

type StarterPrompt = (typeof STARTER_COMMANDS)[number]["prompt"];

interface EmptyWorkspaceProps {
  /** Shows the agent panel; absent where there's none (the live demo). */
  onShowAgent?: (() => Promise<void>) | undefined;
}

export default function EmptyWorkspace({ onShowAgent }: EmptyWorkspaceProps): React.ReactElement {
  // The command last clicked, and whether the clipboard took it
  const [copied, setCopied] = useState<{ prompt: StarterPrompt; wrote: boolean } | null>(null);

  const start = async (prompt: StarterPrompt) => {
    const wrote = await navigator.clipboard.writeText(prompt).then(
      () => true,
      () => false,
    );
    setCopied({ prompt, wrote });
    await onShowAgent?.();
  };

  return (
    <div className={styles.empty}>
      <h2 className={styles.title}>No documents yet</h2>
      <p className={styles.text}>Folio shows them here as soon as they're written.</p>
      {onShowAgent !== undefined && (
        <section className={styles.start} aria-labelledby="empty-workspace-start">
          <h3 id="empty-workspace-start" className={styles.startTitle}>
            Start with Claude Code
          </h3>
          <ul className={styles.commands}>
            {STARTER_COMMANDS.map(({ prompt, description }) => {
              const done = copied?.prompt === prompt && copied.wrote;
              return (
                <li key={prompt}>
                  <button
                    type="button"
                    className={styles.command}
                    onClick={() => void start(prompt)}
                    aria-label={`Copy ${prompt.trim()}`}
                    title="Copy, and show the agent panel"
                  >
                    <span className={styles.commandText}>
                      <code>{prompt.trim()}</code>
                      <span className={styles.description}>{description}</span>
                    </span>
                    <span className={styles.copyIcon} aria-hidden="true">
                      {done ? (
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <path d="M3 8.5l3.5 3.5L13 4.5" />
                        </svg>
                      ) : (
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinejoin="round">
                          <rect x="5.5" y="5.5" width="8" height="8" rx="1" />
                          <path d="M10.5 3.5v-1a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h1" />
                        </svg>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className={styles.hint} aria-live="polite">
            {copied === null ? (
              <>Click a command to copy it and open the agent panel.</>
            ) : copied.wrote ? (
              <>
                Copied <code>{copied.prompt.trim()}</code>: paste it in the agent panel and finish the sentence.
              </>
            ) : (
              <>
                Type <code>{copied.prompt.trim()}</code> in the agent panel and finish the sentence.
              </>
            )}
          </p>
        </section>
      )}
    </div>
  );
}
