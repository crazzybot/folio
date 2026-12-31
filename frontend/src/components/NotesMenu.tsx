import React from "react";
import { NOTE_PLACES } from "../readerPrefs";
import type { NotePlace } from "../readerPrefs";
import styles from "./Menu.module.css";
import NoteStateIcon from "./NoteStateIcon";
import { useMenuButton } from "./useMenuButton";

interface NotesMenuProps {
  notePlace: NotePlace["id"];
  /** Beside is chosen, but the window is too narrow for the column. */
  notesShownInline?: boolean;
  onNotePlaceChange: (id: NotePlace["id"]) => void;
  /** Resolved notes are shown in the document too. */
  showResolved: boolean;
  onShowResolvedChange: (on: boolean) => void;
  /** ⌥⌘N / Ctrl+Alt+N, named in the button's tooltip. */
  shortcut: string;
  /** Class for the trigger button, so it matches the header's other icon buttons. */
  buttonClassName?: string | undefined;
}

/** A page and where its notes go: under a passage, in a column beside it, or dots in the margin. */
export function NotePlaceIcon({ place }: { place: NotePlace["id"] }): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {place === "inline" && (
        <>
          <rect x="1.5" y="2.5" width="13" height="11" rx="1" />
          <path d="M4 5.5h8M4 12h5" />
          <rect x="4" y="7.5" width="8" height="2.5" rx="0.5" />
        </>
      )}
      {place === "beside" && (
        <>
          <rect x="1.5" y="2.5" width="8.5" height="11" rx="1" />
          <path d="M4 5.5h3.5M4 8h3.5M4 10.5h3.5M12.5 4.5h2M12.5 6.5h2M12.5 10h2M12.5 12h2" />
        </>
      )}
      {place === "icons" && (
        <>
          <rect x="1.5" y="2.5" width="13" height="11" rx="1" />
          <path d="M4 5.5h5.5M4 8h5.5M4 10.5h5.5" />
          <circle cx="12" cy="5.5" r="0.9" fill="currentColor" />
          <circle cx="12" cy="10.5" r="0.9" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

/**
 * The header's notes button: the current mode's icon, opening the three
 * modes, and whether resolved notes are shown. A layout choice as much as the outline, so it sits beside its
 * button rather than in the display menu.
 */
export default function NotesMenu({
  notePlace,
  notesShownInline = false,
  onNotePlaceChange,
  showResolved,
  onShowResolvedChange,
  shortcut,
  buttonClassName,
}: NotesMenuProps): React.ReactElement {
  const { open, close, rootRef, menuId, buttonProps, menuProps } = useMenuButton();
  const current = NOTE_PLACES.find((n) => n.id === notePlace) ?? NOTE_PLACES[1];
  const label = `${current.button}${current.id === "beside" && notesShownInline ? " (shown inline: widen the window)" : ""}`;

  return (
    <div className={styles.root} ref={rootRef}>
      <button {...buttonProps} className={buttonClassName} aria-label={label} title={`${label} · ${shortcut} for the next`}>
        <NotePlaceIcon place={current.id} />
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.5 4l2.5 2.5L7.5 4" />
        </svg>
      </button>

      {open && (
        <div {...menuProps} aria-labelledby={`${menuId}-heading`} className={styles.menu}>
          <div id={`${menuId}-heading`} className={styles.heading}>
            Show notes
          </div>
          {NOTE_PLACES.map((n) => {
            const checked = n.id === notePlace;
            return (
              <button
                key={n.id}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                tabIndex={-1}
                className={styles.item}
                onClick={() => {
                  onNotePlaceChange(n.id);
                  close(true);
                }}
              >
                <span className={styles.icon}>
                  <NotePlaceIcon place={n.id} />
                </span>
                <span className={styles.labelWithHint}>
                  {n.label}
                  <span className={styles.hint}>{n.id === "beside" && notesShownInline ? "Shown inline: widen the window" : n.hint}</span>
                </span>
                <span className={styles.check} aria-hidden="true">
                  {checked ? "✓" : ""}
                </span>
              </button>
            );
          })}
          <div className={styles.separator} role="separator" />
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={showResolved}
            tabIndex={-1}
            className={styles.item}
            onClick={() => {
              onShowResolvedChange(!showResolved);
              close(true);
            }}
          >
            <span className={styles.icon}>
              <NoteStateIcon kind="resolved" size={16} />
            </span>
            <span className={styles.label}>Show Resolved Notes</span>
            <span className={styles.check} aria-hidden="true">
              {showResolved ? "✓" : ""}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
