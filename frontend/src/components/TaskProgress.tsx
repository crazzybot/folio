import React, { useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { TaskItem } from "../taskList";
import type { TaskCount } from "../types";
import { visibleHeight, visibleWidth } from "../viewport";
import menuStyles from "./Menu.module.css";
import styles from "./TaskProgress.module.css";
import { useMenuButton } from "./useMenuButton";

/** The menu's widest, and its distance from the edges of the visible page. */
const MENU_MAX_WIDTH = 360;
const MARGIN = 8;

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

/** A task's box in the menu: ticked or not, as in the text. */
function TaskBox({ done }: { done: boolean }): React.ReactElement {
  return (
    <svg
      className={`${styles.box} ${done ? styles.boxDone : ""}`}
      width="12"
      height="12"
      viewBox="0 0 12 12"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="0.75" y="0.75" width="10.5" height="10.5" rx="2" strokeWidth="1.5" />
      {done && <path d="M3.2 6.2 5.1 8l3.7-4" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

/**
 * The document's task count beside its status (task-progress.md). With the
 * tasks to list, it's a menu button: the menu lists them, ticked or not,
 * under their headings, and choosing one goes to it. Focus starts on the
 * first open task, the one an agent working down the plan is on. With
 * every task done, the count is in the done colour, and the menu ends
 * with This Round…: the moment the round is likely finished
 * (round-summary.md).
 */
export default function TaskProgress({
  tasks,
  listTasks,
  onOpenTask,
  onShowRound,
  className,
}: {
  tasks: TaskCount;
  /** The document's tasks as rendered, read when the menu opens. */
  listTasks?: (() => TaskItem[]) | undefined;
  /** Scroll to the task at this index (TaskItem.index). */
  onOpenTask?: ((index: number) => void) | undefined;
  /** Open the summary of what isn't committed yet; offered once every task is done. */
  onShowRound?: (() => void) | undefined;
  className?: string | undefined;
}): React.ReactElement {
  const complete = tasks.done >= tasks.total;
  const { open, close, rootRef, buttonProps, menuProps } = useMenuButton();
  // Read when the menu opens: the text may have changed since the last time
  const items = useMemo(() => (open && listTasks !== undefined ? listTasks() : []), [open, listTasks]);
  // Fixed under the button: the header's details under the document bar scroll, and would clip it.
  // Kept clear of the desktop app's agent panel, which covers the page beside or below it.
  const [place, setPlace] = useState<React.CSSProperties>({});

  useLayoutEffect(() => {
    const button = rootRef.current?.querySelector("button");
    if (!open || button == null) return;
    const rect = button.getBoundingClientRect();
    const top = rect.bottom + 4;
    const maxWidth = Math.min(MENU_MAX_WIDTH, visibleWidth() - 2 * MARGIN);
    setPlace({
      top,
      left: Math.max(MARGIN, Math.min(rect.left, visibleWidth() - maxWidth - MARGIN)),
      maxWidth,
      maxHeight: Math.max(120, visibleHeight() - top - 16),
    });
  }, [open, rootRef]);

  // Focus on the first open task rather than the first in the list (after useMenuButton's own)
  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLElement>('[data-done="false"]')?.focus();
  }, [open, rootRef]);

  // The menu stays where it opened: scrolling the text closes it
  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node && rootRef.current?.contains(e.target))) close(false);
    };
    window.addEventListener("scroll", onScroll, true);
    return () => window.removeEventListener("scroll", onScroll, true);
  }, [open, close, rootRef]);

  const content = (
    <>
      <ProgressRing {...tasks} />
      {tasksText(tasks)}
    </>
  );
  const classes = `${styles.progress} ${complete ? styles.complete : ""} ${className ?? ""}`;
  if (listTasks === undefined || onOpenTask === undefined) return <span className={classes}>{content}</span>;
  return (
    <div ref={rootRef} className={styles.root}>
      <button {...buttonProps} className={`${classes} ${styles.button}`} title="Show the tasks">
        {content}
      </button>
      {open && (
        <div {...menuProps} aria-label="Tasks" className={`${menuStyles.menu} ${styles.menu}`} style={place}>
          {items.length === 0 && <div className={styles.empty}>No tasks shown</div>}
          {items.map((task, i) => [
            task.heading !== null && task.heading !== items[i - 1]?.heading && (
              <div key={`heading-${task.index}`} className={`${menuStyles.heading} ${styles.heading}`}>
                {task.heading}
              </div>
            ),
            <button
              key={task.index}
              type="button"
              role="menuitem"
              tabIndex={-1}
              data-done={task.done}
              className={`${menuStyles.item} ${styles.task} ${task.done ? styles.taskDone : ""}`}
              style={{
                paddingLeft: `calc(var(--space-3) + ${task.depth * 16}px)`,
              }}
              aria-label={`${task.done ? "Done" : "Open"}: ${task.text}`}
              title={task.text}
              onClick={() => {
                close(false);
                onOpenTask(task.index);
              }}
            >
              <TaskBox done={task.done} />
              <span className={styles.taskText}>{task.text || "(empty task)"}</span>
            </button>,
          ])}
          {complete && onShowRound !== undefined && (
            <>
              <div className={menuStyles.separator} role="separator" />
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={menuStyles.item}
                onClick={() => {
                  close(false);
                  onShowRound();
                }}
              >
                This Round…
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
