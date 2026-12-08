import React from "react";
import { DOC_STYLES, FONT_SIZES, READING_WIDTHS } from "../readerPrefs";
import type { DocStyle, FontSize, ReadingWidth } from "../readerPrefs";
import { THEME_OPTIONS } from "../theme";
import type { ThemePreference } from "../theme";
import styles from "./Menu.module.css";

// Colour chips and cards on values in inline code: a row like the others
const SMART_VALUES_OPTIONS = [
  { id: "on", label: "On" },
  { id: "off", label: "Off" },
] as const;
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
  /** Colour chips and cards on values in inline code (smart-values.md). */
  smartValues: boolean;
  onSmartValuesChange: (on: boolean) => void;
  /** Class for the trigger button, so it matches the header's other icon buttons. */
  buttonClassName?: string | undefined;
}

/**
 * Header dropdown for display preferences: appearance (System / Light /
 * Dark), document style, reading width, font size and smart values, each a row of
 * buttons. Picking one applies it and closes the menu, as a menu does.
 * Where notes are shown has its own button (NotesMenu).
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
  smartValues,
  onSmartValuesChange,
  buttonClassName,
}: DisplayMenuProps): React.ReactElement {
  const { open, close, rootRef, menuId, buttonProps, menuProps } = useMenuButton({ rows: true });

  /** One option of a row; `face` is what the button shows when it isn't the label. */
  function option<T extends string>(id: T, label: string, checked: boolean, onPick: (id: T) => void, face?: React.ReactNode) {
    return (
      <button
        key={id}
        type="button"
        role="menuitemradio"
        aria-checked={checked}
        aria-label={face === undefined ? undefined : label}
        title={face === undefined ? undefined : label}
        tabIndex={-1}
        className={styles.segment}
        onClick={() => {
          onPick(id);
          close(true);
        }}
      >
        {face ?? label}
      </button>
    );
  }

  function row(key: string, heading: string, options: React.ReactNode[]) {
    return (
      <div className={styles.section}>
        <div id={`${menuId}-${key}`} className={styles.heading}>
          {heading}
        </div>
        <div role="group" aria-labelledby={`${menuId}-${key}`} className={styles.segments}>
          {options}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.root} ref={rootRef}>
      <button {...buttonProps} className={buttonClassName} aria-label="Display options" title="Display options">
        {/* Text, as the menu is about how the document reads */}
        <span className={styles.aa} aria-hidden="true">
          Aa
        </span>
      </button>

      {open && (
        <div {...menuProps} aria-label="Display options" className={`${styles.menu} ${styles.panel}`}>
          {row("appearance", "Appearance", THEME_OPTIONS.map((o) => option(o.id, o.label, o.id === theme, onThemeChange)))}
          {row(
            "style",
            "Style",
            DOC_STYLES.map((d) =>
              option(d.id, d.label, d.id === docStyle, onDocStyleChange, d.id === "book" ? <span className={styles.serif}>{d.label}</span> : undefined),
            ),
          )}
          {row("width", "Reading width", READING_WIDTHS.map((w) => option(w.id, w.label, w.id === readingWidth, onReadingWidthChange)))}
          {row(
            "font",
            "Font size",
            // An "A" at each size: four labels wouldn't fit the row
            FONT_SIZES.map((f) =>
              option(f.id, f.label, f.id === fontSize, onFontSizeChange, <span style={{ fontSize: f.value }}>A</span>),
            ),
          )}
          {row(
            "values",
            "Smart values",
            SMART_VALUES_OPTIONS.map((o) => option(o.id, o.label, (o.id === "on") === smartValues, (id) => onSmartValuesChange(id === "on"))),
          )}
        </div>
      )}
    </div>
  );
}
