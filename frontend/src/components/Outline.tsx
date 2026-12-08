import React, { useEffect, useRef } from "react";
import type { RefObject } from "react";
import type { TaskCount } from "../types";
import { BookmarkIcon } from "./MarksLayer";
import styles from "./Outline.module.css";
import { useDropdown } from "./useDropdown";

export interface OutlineHeading {
  /** The heading element's id (its anchor). */
  id: string;
  text: string;
  level: number; // 1-6
}

/** The outline as a drop-down from its button (docs/design/outline-dropdown.md). */
export interface OutlineDropdown {
  onClose: () => void;
  /** Its button: a click there is the button's to handle, not one outside the drop-down. */
  anchorRef: RefObject<HTMLElement | null>;
  /** Kept pinned, though shown as the drop-down: the window has no room for the column. */
  pinned: boolean;
  /** The pin in its header; none where the window has no room for the column at all. */
  onPinnedChange?: ((pinned: boolean) => void) | undefined;
  /** Where it hangs, under its button. */
  style?: React.CSSProperties | undefined;
}

interface OutlineProps {
  headings: OutlineHeading[];
  /** The heading of the section being read, highlighted. */
  activeId: string | null;
  onSelect: (id: string) => void;
  /** Highlights in each heading's section, by position in `headings`. */
  highlightCounts?: readonly number[];
  /** Whether each heading is bookmarked, by position in `headings`. */
  bookmarked?: readonly boolean[];
  /** The tasks in each heading's section, its subsections' included, by position in `headings`. */
  taskCounts?: readonly (TaskCount | undefined)[];
  /** Shown as a drop-down over the document, while it's open; else a column beside it. */
  dropdown?: OutlineDropdown | undefined;
}

/**
 * The open document's headings, indented by level, with the section being
 * read highlighted — like VS Code's Outline view.
 */
export default function Outline({
  headings,
  activeId,
  onSelect,
  highlightCounts = [],
  bookmarked = [],
  taskCounts = [],
  dropdown,
}: OutlineProps): React.ReactElement {
  const listRef = useRef<HTMLUListElement>(null);
  const navRef = useRef<HTMLElement>(null);
  // Indent relative to the shallowest heading, so a document without an h1 isn't pushed right
  const minLevel = headings.reduce((min, h) => Math.min(min, h.level), 6);

  // Keep the active entry in view as the document scrolls: once it would
  // leave the list, centre it, so the sections around it show too
  useEffect(() => {
    const list = listRef.current;
    if (activeId === null || list === null) return;
    const item = list.querySelector<HTMLElement>(`[data-id="${CSS.escape(activeId)}"]`);
    if (item === null) return;
    const listBox = list.getBoundingClientRect();
    const itemBox = item.getBoundingClientRect();
    const margin = itemBox.height * 2;
    if (itemBox.top < listBox.top + margin || itemBox.bottom > listBox.bottom - margin) {
      list.scrollTop += itemBox.top - listBox.top - (list.clientHeight - itemBox.height) / 2;
    }
  }, [activeId]);

  const onKeyDown = useDropdown({
    panelRef: navRef,
    listRef,
    onClose: dropdown?.onClose,
    anchorRef: dropdown?.anchorRef,
    // The section being read
    initial: (rows) => rows.find((el) => el.getAttribute("aria-current") === "location"),
  });

  return (
    <nav
      ref={navRef}
      className={dropdown === undefined ? styles.outline : `${styles.outline} ${styles.dropdown}`}
      style={dropdown?.style}
      aria-label="Outline"
      tabIndex={dropdown === undefined ? undefined : -1}
      onKeyDown={onKeyDown}
    >
      {dropdown?.onPinnedChange === undefined ? (
        <h2 className={styles.heading}>Outline</h2>
      ) : (
        <div className={styles.dropdownHeader}>
          <h2 className={styles.heading}>Outline</h2>
          <PinButton pinned={dropdown.pinned} onChange={dropdown.onPinnedChange} />
        </div>
      )}
      {/* Pinned, but shown here: say why, or the pin looks like it did nothing */}
      {dropdown?.pinned === true && (
        <p className={styles.pinnedHint}>
          {dropdown.onPinnedChange === undefined
            ? "Pinned: a column on a wider window."
            : "Pinned: a column once there's room beside the notes. Widen the window, or hide the document list."}
        </p>
      )}
      {headings.length === 0 ? (
        <p className={styles.empty}>No headings in this document.</p>
      ) : (
        <ul className={styles.list} ref={listRef}>
          {headings.map((h, i) => {
            const count = highlightCounts[i] ?? 0;
            const tasks = taskCounts[i];
            const marks = [
              ...(tasks === undefined ? [] : [`${tasks.done} of ${tasks.total} ${tasks.total === 1 ? "task" : "tasks"} done`]),
              ...(bookmarked[i] === true ? ["bookmarked"] : []),
              ...(count > 0 ? [`${count} ${count === 1 ? "highlight" : "highlights"}`] : []),
            ];
            return (
              <li key={`${h.id}-${i}`}>
                <button
                  type="button"
                  data-id={h.id}
                  className={`${styles.item} ${h.id === activeId ? styles.active : ""}`}
                  style={{ paddingLeft: `${12 + (h.level - minLevel) * 12}px` }}
                  aria-current={h.id === activeId ? "location" : undefined}
                  title={h.text}
                  aria-label={marks.length > 0 ? `${h.text}, ${marks.join(", ")}` : undefined}
                  onClick={() => onSelect(h.id)}
                >
                  <span className={styles.itemText}>{h.text}</span>
                  {tasks !== undefined && (
                    <span className={`${styles.tasks} ${tasks.done >= tasks.total ? styles.tasksDone : ""}`} aria-hidden="true">
                      {tasks.done} of {tasks.total}
                    </span>
                  )}
                  {bookmarked[i] === true && (
                    <span className={styles.bookmark} aria-hidden="true">
                      <BookmarkIcon filled />
                    </span>
                  )}
                  {count > 0 && (
                    <span className={styles.marks} aria-hidden="true">
                      {count}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

/** Pins the outline as a column beside the document, or unpins it. */
function PinButton({ pinned, onChange }: { pinned: boolean; onChange: (pinned: boolean) => void }): React.ReactElement {
  const label = pinned ? "Unpin the outline" : "Pin the outline beside the document";
  return (
    <button
      type="button"
      className={`${styles.pin} ${pinned ? styles.pinned : ""}`}
      onClick={() => onChange(!pinned)}
      aria-pressed={pinned}
      aria-label={label}
      title={label}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 2h4M7 2v4.5L4.5 9.5h7L9 6.5V2" fill={pinned ? "currentColor" : "none"} />
        <path d="M8 9.5V14" />
      </svg>
    </button>
  );
}
