import React, { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import type { TaskCount } from "../types";
import { BookmarkIcon } from "./MarksLayer";
import styles from "./Outline.module.css";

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

  const isDropdown = dropdown !== undefined;
  const onClose = dropdown?.onClose;
  const anchorRef = dropdown?.anchorRef;

  // The drop-down opens with the section being read focused, and gives focus
  // back to its button as it closes, unless focus has moved on since
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!isDropdown || nav === null) return;
    const opener = anchorRef?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const items = [...nav.querySelectorAll<HTMLElement>("[data-id]")];
    (items.find((el) => el.getAttribute("aria-current") === "location") ?? items[0] ?? nav).focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      if (active === null || active === document.body || nav.contains(active)) {
        opener?.focus({ preventScroll: true });
      }
    };
    // Once, as it opens: the section being read then is where focus starts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDropdown]);

  // A click anywhere else closes the drop-down; scrolling the text doesn't
  useEffect(() => {
    if (onClose === undefined) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (navRef.current?.contains(target) || anchorRef?.current?.contains(target)) return;
      onClose?.();
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [onClose, anchorRef]);

  // ↑/↓, Home and End move through the headings; Enter jumps (the button's
  // own click); Escape and Tab close
  function onKeyDown(e: React.KeyboardEvent) {
    if (onClose === undefined) return;
    if (e.key === "Escape" || e.key === "Tab") {
      if (e.key === "Escape") e.preventDefault();
      onClose();
      return;
    }
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-id]") ?? [])];
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    if (e.key === "ArrowDown") next = items[Math.min(index + 1, items.length - 1)];
    else if (e.key === "ArrowUp") next = items[Math.max(index - 1, 0)];
    else if (e.key === "Home") next = items[0];
    else if (e.key === "End") next = items[items.length - 1];
    else return;
    e.preventDefault();
    next?.focus();
    next?.scrollIntoView({ block: "nearest" });
  }

  return (
    <nav
      ref={navRef}
      className={dropdown === undefined ? styles.outline : `${styles.outline} ${styles.dropdown}`}
      style={dropdown?.style}
      aria-label="Outline"
      tabIndex={dropdown === undefined ? undefined : -1}
      onKeyDown={dropdown === undefined ? undefined : onKeyDown}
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
