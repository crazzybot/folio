import React from "react";
import { DOCUMENT_SORTS } from "../documentSort";
import type { DocumentSort } from "../documentSort";
import styles from "./Menu.module.css";
import { useMenuButton } from "./useMenuButton";

interface SortMenuProps {
  sort: DocumentSort;
  onSortChange: (sort: DocumentSort) => void;
  /** Class for the trigger button, so it matches the list's other tool buttons. */
  buttonClassName?: string | undefined;
}

/**
 * The Documents list's sort button (document-sort.md): the four orders,
 * the chosen one ticked. Folders stay by name whichever is chosen.
 */
export default function SortMenu({ sort, onSortChange, buttonClassName }: SortMenuProps): React.ReactElement {
  const { open, close, rootRef, menuId, buttonProps, menuProps } = useMenuButton();
  const current = DOCUMENT_SORTS.find((s) => s.value === sort) ?? DOCUMENT_SORTS[2];

  return (
    <div className={styles.root} ref={rootRef}>
      <button {...buttonProps} className={buttonClassName} aria-label="Sort documents" title={`Sorted by ${current?.label.toLowerCase()}`}>
        {/* Lines of falling length, with an arrow down */}
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 4h7M2 8h5M2 12h3" />
          <path d="M12.5 3v10M10.5 11l2 2 2-2" />
        </svg>
      </button>

      {open && (
        <div {...menuProps} aria-labelledby={`${menuId}-heading`} className={styles.menu}>
          <div id={`${menuId}-heading`} className={styles.heading}>
            Sort by
          </div>
          {DOCUMENT_SORTS.map((s) => {
            const checked = s.value === sort;
            return (
              <button
                key={s.value}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                tabIndex={-1}
                className={styles.item}
                onClick={() => {
                  onSortChange(s.value);
                  close(true);
                }}
              >
                <span className={styles.label}>{s.label}</span>
                <span className={styles.check} aria-hidden="true">
                  {checked ? "✓" : ""}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
