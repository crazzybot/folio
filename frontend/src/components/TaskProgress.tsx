import React from "react";
import type { TaskCount } from "../types";
import styles from "./TaskProgress.module.css";

/** "3 of 8 tasks". */
export function tasksText({ done, total }: TaskCount): string {
  return `${done} of ${total} ${total === 1 ? "task" : "tasks"}`;
}

/** A ring filled as far as the tasks are done. */
function ProgressRing({ done, total }: TaskCount): React.ReactElement {
  const radius = 5.5;
  const length = 2 * Math.PI * radius;
  return (
    <svg className={styles.ring} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <circle className={styles.track} cx="7" cy="7" r={radius} fill="none" strokeWidth="2" />
      {done > 0 && (
        <circle
          className={styles.fill}
          cx="7"
          cy="7"
          r={radius}
          fill="none"
          strokeWidth="2"
          strokeDasharray={`${(length * done) / total} ${length}`}
          transform="rotate(-90 7 7)"
        />
      )}
    </svg>
  );
}

/**
 * The document's task count beside its status (task-progress.md). While
 * tasks are open it's a button to the first one, the one an agent working
 * down the plan is on; with all done, a plain count in the done colour.
 */
export default function TaskProgress({
  tasks,
  onOpenTask,
  className,
}: {
  tasks: TaskCount;
  onOpenTask?: (() => void) | undefined;
  className?: string | undefined;
}): React.ReactElement {
  const complete = tasks.done >= tasks.total;
  const content = (
    <>
      <ProgressRing {...tasks} />
      {tasksText(tasks)}
    </>
  );
  if (complete || onOpenTask === undefined) {
    return <span className={`${styles.progress} ${complete ? styles.complete : ""} ${className ?? ""}`}>{content}</span>;
  }
  return (
    <button
      type="button"
      className={`${styles.progress} ${styles.button} ${className ?? ""}`}
      onClick={onOpenTask}
      title="Go to the first open task"
    >
      {content}
    </button>
  );
}
