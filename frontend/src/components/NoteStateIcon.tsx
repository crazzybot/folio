import React from "react";
import { NOTE_ICON_PATHS, STROKE_WIDTH } from "../noteIcons";
import type { NoteIconKind } from "../noteIcons";
import { needsYou } from "../sending";
import styles from "./NoteStateIcon.module.css";

/**
 * A note's icon for its place in the review loop (noteIcons.ts): in the
 * accent colour while the agent waits on the user or has answered; an
 * unsent note, the user's own to send, in the text colour.
 */
export default function NoteStateIcon({ kind, size = 16 }: { kind: NoteIconKind; size?: number }): React.ReactElement {
  return (
    <svg
      className={kind === "open" ? styles.yours : needsYou(kind) ? styles.needsYou : kind === "resolved" ? styles.done : undefined}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={STROKE_WIDTH}
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {NOTE_ICON_PATHS[kind].map((p) => (
        <path
          key={p.d}
          d={p.d}
          fill={p.fill === true ? "currentColor" : "none"}
          stroke={p.knockout === true ? "var(--color-on-accent)" : undefined}
          strokeWidth={p.width}
        />
      ))}
    </svg>
  );
}
