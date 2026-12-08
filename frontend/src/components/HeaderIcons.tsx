import React from "react";

// The document header's icons, shared by its buttons and the ⋯ menu that
// holds them on a narrow window.

export function BookmarkIcon({ filled }: { filled: boolean }): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 2h8v12l-4-3-4 3z" fill={filled ? "currentColor" : "none"} />
    </svg>
  );
}

/** A pencil: open in the editor. */
export function EditorIcon(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.5 2.5l3 3L6 13H3v-3z" />
      <path d="M9 4l3 3" />
    </svg>
  );
}

/** A list of headings, indented by level; dimmed while the outline is hidden. */
export function OutlineIcon({ shown }: { shown: boolean }): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
      <path d="M2.5 4h11M5 7.33h8.5M5 10.67h8.5M7.5 14h6" opacity={shown ? 1 : 0.7} />
    </svg>
  );
}

export function PrintIcon(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinejoin="round" aria-hidden="true">
      <path d="M4.5 6V1.5h7V6" />
      <path d="M4.5 12h-2a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-2" />
      <rect x="4.5" y="9.5" width="7" height="5" />
    </svg>
  );
}

/** A highlighter and its stroke: the document's marks. */
export function MarksIcon(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d="M10.5 1.5l3 3-5.5 5.5h-3v-3z" />
      <path d="M5 10l-2 2.5h3" />
      <path d="M2 14.5h12" strokeWidth="1.5" />
    </svg>
  );
}
