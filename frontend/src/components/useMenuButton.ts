import { useCallback, useEffect, useId, useRef, useState } from "react";
import type React from "react";

/** A header menu's items: plain items, and options with a check. */
const ITEMS = '[role="menuitem"]:not(:disabled), [role="menuitemradio"], [role="menuitemcheckbox"]';

/**
 * The WAI-ARIA menu button pattern, shared by the header's menus: the
 * button opens the menu on click or an arrow key, focus starts on the
 * checked option (else the first item), arrow keys move, Escape closes and
 * returns focus, and a click anywhere else closes it.
 *
 * With `rows`, each `role="group"` is a row of options: ←/→ move within the
 * row, ↑/↓ to the checked option of the row above or below.
 */
export function useMenuButton({ rows = false }: { rows?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const items = useCallback(() => [...(menuRef.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])], []);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const all = items();
    (all.find((el) => el.getAttribute("aria-checked") === "true") ?? all[0])?.focus();
  }, [open, items]);

  // Clicking anywhere else closes the menu
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) close(false);
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open, close]);

  /** ↑/↓/←/→ in a menu of rows; undefined for any other key. */
  function moveInRows(key: string): HTMLElement | undefined {
    const groups = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="group"]') ?? [])];
    const at = groups.findIndex((g) => g.contains(document.activeElement));
    const row = groups[at];
    if (row === undefined) return undefined;
    const inRow = [...row.querySelectorAll<HTMLElement>(ITEMS)];
    const index = inRow.indexOf(document.activeElement as HTMLElement);
    if (key === "ArrowRight") return inRow[(index + 1) % inRow.length];
    if (key === "ArrowLeft") return inRow[(index - 1 + inRow.length) % inRow.length];
    if (key !== "ArrowDown" && key !== "ArrowUp") return undefined;
    const other = groups[(at + (key === "ArrowDown" ? 1 : -1) + groups.length) % groups.length];
    const options = [...(other?.querySelectorAll<HTMLElement>(ITEMS) ?? [])];
    return options.find((el) => el.getAttribute("aria-checked") === "true") ?? options[0];
  }

  function onMenuKeyDown(e: React.KeyboardEvent) {
    if (rows && ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      moveInRows(e.key)?.focus();
      return;
    }
    const all = items();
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

  /** Props for the trigger button. */
  const buttonProps = {
    ref: buttonRef,
    type: "button" as const,
    "aria-haspopup": "menu" as const,
    "aria-expanded": open,
    "aria-controls": open ? menuId : undefined,
    onClick: () => setOpen((o) => !o),
    onKeyDown: onButtonKeyDown,
  };

  /** Props for the menu itself. */
  const menuProps = { id: menuId, ref: menuRef, role: "menu" as const, onKeyDown: onMenuKeyDown };

  /** Open the menu from elsewhere, such as a keyboard shortcut. */
  const show = useCallback(() => setOpen(true), []);

  return { open, close, show, rootRef, menuId, buttonProps, menuProps };
}
