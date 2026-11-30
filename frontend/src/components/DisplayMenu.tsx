import React from "react";
import { DOC_STYLES, FONT_SIZES, READING_WIDTHS } from "../readerPrefs";
import type { DocStyle, FontSize, ReadingWidth } from "../readerPrefs";
import { THEME_OPTIONS } from "../theme";
import type { ThemePreference } from "../theme";
import styles from "./Menu.module.css";
import { useMenuButton } from "./useMenuButton";

interface DisplayMenuProps {
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  readingWidth: ReadingWidth["id"];
  onReadingWidthChange: (id: ReadingWidth["id"]) => void;
  fontSize: FontSize["id"];
  onFontSizeChange: (id: FontSize["id"]) => void;
  docStyle: DocStyle["id"];
  onDocStyleChange: (id: DocStyle["id"]) => void;
  /** Class for the trigger button, so it matches the header's other icon buttons. */
  buttonClassName?: string | undefined;
}

/**
 * Header dropdown for display preferences: appearance (System / Light /
 * Dark), document style, reading width and font size. Where notes are shown
 * has its own button (NotesMenu).
 */
export default function DisplayMenu({
  theme,
  onThemeChange,
  readingWidth,
  onReadingWidthChange,
  fontSize,
  onFontSizeChange,
  docStyle,
  onDocStyleChange,
  buttonClassName,
}: DisplayMenuProps): React.ReactElement {
  const { open, close, rootRef, menuId, buttonProps, menuProps } = useMenuButton();

  function option<T extends string>(id: T, label: string, checked: boolean, onPick: (id: T) => void) {
    return (
      <button
        key={id}
        type="button"
        role="menuitemradio"
        aria-checked={checked}
        tabIndex={-1}
        className={styles.item}
        onClick={() => {
          onPick(id);
          close(true);
        }}
      >
        <span className={styles.check} aria-hidden="true">
          {checked ? "✓" : ""}
        </span>
        {label}
      </button>
    );
  }

  return (
    <div className={styles.root} ref={rootRef}>
      <button {...buttonProps} className={buttonClassName} aria-label="Display options" title="Display options">
        {/* Half-filled circle: light / dark */}
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="6" stroke="currentColor" />
          <path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor" />
        </svg>
      </button>

      {open && (
        <div {...menuProps} aria-label="Display options" className={styles.menu}>
          <div role="group" aria-labelledby={`${menuId}-appearance`}>
            <div id={`${menuId}-appearance`} className={styles.heading}>
              Appearance
            </div>
            {THEME_OPTIONS.map((o) => option(o.id, o.label, o.id === theme, onThemeChange))}
          </div>
          <div role="separator" className={styles.separator} />
          <div role="group" aria-labelledby={`${menuId}-style`}>
            <div id={`${menuId}-style`} className={styles.heading}>
              Style
            </div>
            {DOC_STYLES.map((d) => option(d.id, d.label, d.id === docStyle, onDocStyleChange))}
          </div>
          <div role="separator" className={styles.separator} />
          <div role="group" aria-labelledby={`${menuId}-width`}>
            <div id={`${menuId}-width`} className={styles.heading}>
              Reading width
            </div>
            {READING_WIDTHS.map((w) => option(w.id, w.label, w.id === readingWidth, onReadingWidthChange))}
          </div>
          <div role="separator" className={styles.separator} />
          <div role="group" aria-labelledby={`${menuId}-font`}>
            <div id={`${menuId}-font`} className={styles.heading}>
              Font size
            </div>
            {FONT_SIZES.map((f) => option(f.id, f.label, f.id === fontSize, onFontSizeChange))}
          </div>
        </div>
      )}
    </div>
  );
}
