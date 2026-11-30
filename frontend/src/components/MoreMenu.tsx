import React from "react";
import styles from "./Menu.module.css";
import { useMenuButton } from "./useMenuButton";

export interface MoreMenuItem {
  id: string;
  label: string;
  /** Shown at the item's end: "⌘P". */
  shortcut?: string;
  icon: React.ReactNode;
  disabled?: boolean;
  /** A line above it: between the buttons folded in and the menu's own items. */
  separatorBefore?: boolean;
  onSelect: () => void;
}

interface MoreMenuProps {
  items: readonly MoreMenuItem[];
  /** Class for the trigger button, so it matches the header's other icon buttons. */
  buttonClassName?: string | undefined;
  /** Set to the button's box: what a folded button's popover opens under. */
  anchorRef?: React.RefObject<HTMLDivElement | null>;
}

/**
 * The header's ⋯ button: actions used too rarely for a button of their own,
 * and on a narrow window the buttons folded into it (useToolbarFold).
 */
export default function MoreMenu({ items, buttonClassName, anchorRef }: MoreMenuProps): React.ReactElement {
  const { open, close, rootRef, buttonProps, menuProps } = useMenuButton();

  return (
    <div
      className={styles.root}
      ref={(el) => {
        rootRef.current = el;
        if (anchorRef) anchorRef.current = el;
      }}
    >
      <button {...buttonProps} className={buttonClassName} aria-label="More actions" title="More actions">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="3.5" cy="8" r="1.1" />
          <circle cx="8" cy="8" r="1.1" />
          <circle cx="12.5" cy="8" r="1.1" />
        </svg>
      </button>

      {open && (
        <div {...menuProps} aria-label="More actions" className={styles.menu}>
          {items.map((item) => [
            item.separatorBefore === true && <div key={`${item.id}-separator`} role="separator" className={styles.separator} />,
            <button
              key={item.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={styles.item}
              disabled={item.disabled}
              onClick={() => {
                close(true);
                item.onSelect();
              }}
            >
              <span className={styles.icon} aria-hidden="true">
                {item.icon}
              </span>
              <span className={styles.label}>{item.label}</span>
              {item.shortcut !== undefined && <span className={styles.shortcut}>{item.shortcut}</span>}
            </button>,
          ])}
        </div>
      )}
    </div>
  );
}
