import type { AgentsElsewhere } from "../agents";
import styles from "./AgentElsewhere.module.css";

/** What a note editor says in place of Send: where the agents in a loop take notes from instead. */
export interface ElsewhereHint extends AgentsElsewhere {
  /** Start the agent panel's session in the workspace; null when no agent there runs in the panel. */
  openInWorkspace: (() => void) | null;
}

/**
 * Under a note editor's Save while agents are in a loop on other folders
 * only: the note can't reach them. The agent panel's session can start again
 * in the workspace, which takes notes from every document.
 */
export default function AgentElsewhere({ hint }: { hint: ElsewhereHint }) {
  return (
    <p className={styles.elsewhere}>
      {hint.sentence}
      {hint.openInWorkspace !== null && (
        <>
          {" "}
          <button type="button" className={styles.link} onClick={hint.openInWorkspace}>
            Open Agent in Workspace
          </button>
        </>
      )}
    </p>
  );
}
