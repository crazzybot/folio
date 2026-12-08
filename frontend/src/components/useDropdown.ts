import { useEffect, useLayoutEffect } from "react";
import type React from "react";
import type { RefObject } from "react";

/** A drop-down's rows: what ↑/↓ move between. */
const ROWS = "[data-id]";

interface DropdownOptions {
  /** The drop-down itself. */
  panelRef: RefObject<HTMLElement | null>;
  /** Its scrolling list of rows. */
  listRef: RefObject<HTMLElement | null>;
  /** Closes it; undefined while it isn't a drop-down (the outline as a column). */
  onClose: (() => void) | undefined;
  /** Its button: a click there is the button's to handle, not one outside the drop-down. */
  anchorRef: RefObject<HTMLElement | null> | undefined;
  /** The row focused as it opens; else the first. */
  initial?: (rows: HTMLElement[]) => HTMLElement | undefined;
}

/**
 * A list under a document bar button that closes once used: the outline
 * (docs/design/outline-dropdown.md) and the document's marks
 * (marks-dropdown.md). It opens with a row focused and gives focus back to
 * its button as it closes; ↑/↓, Home and End move through the rows, Enter
 * is the row's own click; Escape, Tab and a click anywhere else close it.
 * Returns the drop-down's key handler.
 */
export function useDropdown({ panelRef, listRef, onClose, anchorRef, initial }: DropdownOptions): ((e: React.KeyboardEvent) => void) | undefined {
  const isDropdown = onClose !== undefined;

  // Focus back to the button as it closes, unless focus has moved on since
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!isDropdown || panel === null) return;
    const opener = anchorRef?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const rows = [...panel.querySelectorAll<HTMLElement>(ROWS)];
    (initial?.(rows) ?? rows[0] ?? panel).focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      if (active === null || active === document.body || panel.contains(active)) {
        opener?.focus({ preventScroll: true });
      }
    };
    // Once, as it opens: the row to start from is the one then
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDropdown]);

  // A click anywhere else closes the drop-down; scrolling the text doesn't
  useEffect(() => {
    if (onClose === undefined) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || anchorRef?.current?.contains(target)) return;
      onClose?.();
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [onClose, anchorRef, panelRef]);

  if (onClose === undefined) return undefined;
  return (e: React.KeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Tab") {
      if (e.key === "Escape") e.preventDefault();
      onClose();
      return;
    }
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>(ROWS) ?? [])];
    if (rows.length === 0) return;
    const index = rows.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    if (e.key === "ArrowDown") next = rows[Math.min(index + 1, rows.length - 1)];
    else if (e.key === "ArrowUp") next = rows[Math.max(index - 1, 0)];
    else if (e.key === "Home") next = rows[0];
    else if (e.key === "End") next = rows[rows.length - 1];
    else return;
    e.preventDefault();
    next?.focus();
    next?.scrollIntoView({ block: "nearest" });
  };
}
