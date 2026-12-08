import React, { useRef } from "react";
import type { RefObject } from "react";
import { documentNoteIcon, documentNoteMessage, highlightRow, needsYou } from "../documentMarks";
import type { DocumentMarkGroup, DocumentMarkRow } from "../documentMarks";
import { NOTE_ICON_LABELS } from "../noteIcons";
import type { NoteIconKind } from "../noteIcons";
import type { DocumentNote } from "../types";
import { BookmarkIcon } from "./HeaderIcons";
import { noteIconOf } from "./MarksLayer";
import NoteStateIcon from "./NoteStateIcon";
import type { OutlineHeading } from "./Outline";
import outlineStyles from "./Outline.module.css";
import styles from "./MarksDropdown.module.css";
import { useDropdown } from "./useDropdown";

interface MarksDropdownProps {
  groups: readonly DocumentMarkGroup[];
  /** The outline's headings, which the groups and bookmarks refer to by position. */
  headings: readonly OutlineHeading[];
  /** The document's status, for the icon of its note. */
  status: string | null | undefined;
  onOpenHighlight: (id: string) => void;
  onOpenNote: () => void;
  /** Scroll to a heading, by its element's id. */
  onOpenHeading: (id: string) => void;
  onClose: () => void;
  /** Its button: a click there is the button's to handle, not one outside the drop-down. */
  anchorRef: RefObject<HTMLElement | null>;
  /** Where it hangs, under its button. */
  style?: React.CSSProperties | undefined;
}

/**
 * The open document's marks as a drop-down from the document bar
 * (docs/design/marks-dropdown.md): every note, highlight and heading
 * bookmark under its section's heading, the notes waiting on the reader
 * marked. Picking one closes it and goes there, its thread open.
 */
export default function MarksDropdown({
  groups,
  headings,
  status,
  onOpenHighlight,
  onOpenNote,
  onOpenHeading,
  onClose,
  anchorRef,
  style,
}: MarksDropdownProps): React.ReactElement {
  const panelRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // It opens on the first note waiting on the reader, which is usually why it's opened
  const onKeyDown = useDropdown({ panelRef, listRef, onClose, anchorRef, initial: (rows) => rows.find((el) => el.dataset.waiting !== undefined) });

  function open(row: DocumentMarkRow) {
    onClose();
    if (row.kind === "note") onOpenNote();
    else if (row.kind === "highlight") onOpenHighlight(row.highlight.id);
    else {
      const heading = headings[row.heading];
      if (heading !== undefined) onOpenHeading(heading.id);
    }
  }

  function renderRow(row: DocumentMarkRow) {
    const waiting = needsYou(row);
    const common = {
      type: "button" as const,
      "data-id": row.key,
      "data-waiting": waiting ? "" : undefined,
      className: waiting ? `${styles.row} ${styles.waiting}` : styles.row,
      onClick: () => open(row),
    };
    if (row.kind === "bookmark") {
      const text = headings[row.heading]?.text ?? "";
      return (
        <button {...common} key={row.key} aria-label={`Bookmark: ${text}`} title={text}>
          <span className={`${styles.icon} ${styles.bookmark}`}>
            <BookmarkIcon filled />
          </span>
          <span className={styles.text}>
            <span className={styles.line}>{text}</span>
          </span>
        </button>
      );
    }
    if (row.kind === "note") return <NoteRow {...common} key={row.key} note={row.note} status={status} />;
    const h = row.highlight;
    const shown = highlightRow(h, h.note !== null || h.private === false ? noteIconOf(h) : null);
    return (
      <button
        {...common}
        key={row.key}
        aria-label={`${shown.icon === null ? "Highlight" : NOTE_ICON_LABELS[shown.icon]}${waiting ? ", needs you" : ""}: “${shown.quote}”${shown.message === "" ? "" : `. ${shown.message}`}`}
        title={h.quote.exact}
      >
        <span className={styles.icon}>
          {shown.icon === null ? <span className={`${styles.swatch} ${styles[h.color]}`} /> : <NoteStateIcon kind={shown.icon} size={14} />}
        </span>
        <span className={styles.text}>
          <span className={`${styles.line} ${styles.quote}`}>“{shown.quote}”</span>
          {shown.message !== "" && <span className={`${styles.line} ${styles.message}`}>{shown.message}</span>}
        </span>
      </button>
    );
  }

  function groupTitle(group: DocumentMarkGroup): string | null {
    if (group.heading === "top") return null;
    if (group.heading === "unplaced") return "Not found in the text";
    return headings[group.heading]?.text ?? null;
  }

  return (
    <nav
      ref={panelRef}
      className={`${outlineStyles.outline} ${outlineStyles.dropdown} ${styles.dropdown}`}
      style={style}
      aria-label="Marks in this document"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <h2 className={outlineStyles.heading}>Marks</h2>
      <div className={styles.list} ref={listRef}>
        {groups.map((group) => {
          const title = groupTitle(group);
          return (
            <section key={group.key} className={styles.group} aria-label={title ?? "Top of the document"}>
              {title !== null && (
                <h3 className={styles.groupTitle} title={title}>
                  {title}
                </h3>
              )}
              {group.rows.map((row) => renderRow(row))}
            </section>
          );
        })}
      </div>
    </nav>
  );
}

/** The note on the document as a whole: its requested status or "On the document", and its latest message. */
function NoteRow({
  note,
  status,
  ...button
}: { note: DocumentNote; status: string | null | undefined } & React.ButtonHTMLAttributes<HTMLButtonElement> & {
    "data-id": string;
    "data-waiting": string | undefined;
  }): React.ReactElement {
  const icon: NoteIconKind = documentNoteIcon(note, status);
  const label = note.requestedStatus === null ? "On the document" : `On the document: status ${note.requestedStatus}`;
  const message = documentNoteMessage(note);
  const waiting = button["data-waiting"] !== undefined;
  return (
    <button {...button} aria-label={`${NOTE_ICON_LABELS[icon]}${waiting ? ", needs you" : ""}: ${label}${message === "" ? "" : `. ${message}`}`}>
      <span className={styles.icon}>
        <NoteStateIcon kind={icon} size={14} />
      </span>
      <span className={styles.text}>
        <span className={`${styles.line} ${styles.quote}`}>{label}</span>
        {message !== "" && <span className={`${styles.line} ${styles.message}`}>{message}</span>}
      </span>
    </button>
  );
}
