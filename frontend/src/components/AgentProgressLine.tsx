/**
 * AgentProgressLine.tsx — How the agent is getting on with a note or a
 * message sent to it: a pulsing dot while it waits to be taken, dots as in a
 * chat while the agent works on it, and no dots once it stopped. The answer
 * takes its place when it arrives.
 */

import type { AgentProgress } from "../sending";
import styles from "./AgentProgressLine.module.css";

interface AgentProgressLineProps {
  stage: AgentProgress["stage"];
  text: string;
  /** After the text, and not announced: a time that changes as it passes. */
  children?: React.ReactNode;
}

export default function AgentProgressLine({ stage, text, children }: AgentProgressLineProps): React.ReactElement {
  return (
    <div className={`${styles.progress} ${stage === "stopped" ? styles.stopped : ""}`}>
      {stage === "queued" && <span className={styles.pulse} aria-hidden="true" />}
      {stage === "working" && (
        <span className={styles.typing} aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      )}
      <span className={styles.text}>
        <span role="status">{text}</span>
        {children}
      </span>
    </div>
  );
}
