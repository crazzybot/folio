import { useCallback, useEffect, useId, useRef, useState } from "react";
import type React from "react";

/** A header menu's items: plain items, and options with a check. */
const ITEMS = '[role="menuitem"]:not(:disabled), [role="menuitemradio"]';

/**
 * The WAI-ARIA menu button pattern, shared by the header's menus: the
 * button opens the menu on click or an arrow key, focus starts on the
 * checked option (else the first item), arrow keys move, Escape closes and
 * returns focus, and a click anywhere else closes it.
 */
export function useMenuButton() {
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

  function onMenuKeyDown(e: React.KeyboardEvent) {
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

  return { open, close, rootRef, menuId, buttonProps, menuProps };
}
