import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import styles from "./MoreMenu.module.css";

export interface MoreMenuItem {
  id: string;
  label: string;
  /** Shown at the item's end: "⌘P". */
  shortcut?: string;
  icon: React.ReactNode;
  disabled?: boolean;
  onSelect: () => void;
}

interface MoreMenuProps {
  items: readonly MoreMenuItem[];
  /** Class for the trigger button, so it matches the header's other icon buttons. */
  buttonClassName?: string | undefined;
}

/**
 * The header's ⋯ button: actions used too rarely for a button of their own.
 * Follows the WAI-ARIA menu button pattern, as the display menu does: arrow
 * keys move between items, Enter/Space picks one, Escape closes.
 */
export default function MoreMenu({ items, buttonClassName }: MoreMenuProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const menuItems = useCallback(
    () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])],
    [],
  );

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (open) menuItems()[0]?.focus();
  }, [open, menuItems]);

  // Clicking anywhere else closes the menu
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) close(false);
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open, close]);

  function onMenuKeyDown(e: React.KeyboardEvent) {
    const all = menuItems();
    const index = all.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    switch (e.key) {
      case "ArrowDown":
        next = all[(index + 1) % all.length];
        break;
      case "ArrowUp":
        next = all[(index - 1 + all.length) % all.length];
        break;
      case "Home":
        next = all[0];
        break;
      case "End":
        next = all[all.length - 1];
        break;
      case "Escape":
        e.preventDefault();
        close(true);
        return;
      case "Tab":
        close(false);
        return;
      default:
        return;
    }
    e.preventDefault();
    next?.focus();
  }

  function onButtonKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
    }
  }

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={buttonClassName}
        aria-label="More actions"
        title="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onButtonKeyDown}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="3.5" cy="8" r="1.1" />
          <circle cx="8" cy="8" r="1.1" />
          <circle cx="12.5" cy="8" r="1.1" />
        </svg>
      </button>

      {open && (
        <div id={menuId} ref={menuRef} role="menu" aria-label="More actions" className={styles.menu} onKeyDown={onMenuKeyDown}>
          {items.map((item) => (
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
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
