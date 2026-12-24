import React, { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { NoteIconKind } from "../noteIcons";
import { NOTE_ICON_LABELS } from "../noteIcons";
import { collapseRank, layoutNotes } from "../notesLayout";
import type { LayoutNote, NotesLayout } from "../notesLayout";
import type { LatestMessage } from "../threads";
import { countLabel } from "../screenshots";
import NoteStateIcon from "./NoteStateIcon";
import { ScreenshotCount } from "./Screenshots";
import styles from "./NotesColumn.module.css";

/** A highlight's note as a card in the column (docs/design/notes-column.md §2). */
export interface NoteCard {
  id: string;
  /** Where its passage's first line is, from the top of the scrolling area: the card's highest place. */
  anchor: number;
  color: string;
  /** Its state icon, as its margin icon would show (a private note's too). */
  icon: NoteIconKind;
  note: string;
  /** Who wrote it, for an agent's own note: "Question from Claude Code". */
  by: string | null;
  /** How many screenshots the text shown has. */
  images: number;
  /** With replies: the latest message, shown in place of the note. */
  latest: LatestMessage | null;
  /** Its passage isn't in the text any more: the card is by its section's heading. */
  detached: boolean;
  /** What the user hasn't seen on it, "2 new replies"; "" when nothing is. */
  news: string;
  /** Where a table note is, "Cost", as an inline note labels it. */
  where?: string;
}

/** A one-line card at the top of the column: a request about the document (request-answers.md §3). */
export interface HeadCard {
  /** "Claude Code: Done · You asked: Implement it". */
  text: string;
  /** Opens the request in Messages. */
  onOpen: () => void;
}

/** From the request's card to the notes under it. */
const HEAD_GAP = 8;

/**
 * The notes column: a card for each note, beside the text, or one line or an
 * icon in a row where there are too many (notesLayout.ts). Laid out in two passes, as
 * cards' heights depend on their text: placed at their anchors, measured,
 * then moved or collapsed where they'd overlap. A collapsed card stays,
 * hidden, to be measured. Again whenever a card's height changes: the selected card holds the whole thread and the
 * popover's controls (MarksLayer puts them in it), and grows as a note or
 * reply is written.
 */
export default function NotesColumn({
  cards,
  left,
  hovered,
  selected,
  onSlot,
  onOpen,
  head = null,
}: {
  cards: readonly NoteCard[];
  /** Above the notes, at the top of the document: the latest request about it. */
  head?: HeadCard | null;
  /** The column's left edge, from the left of the scrolling area. */
  left: number;
  hovered: string | null;
  /** The selected card: an empty element for the popover, given to `onSlot`. */
  selected: string | null;
  onSlot: (el: HTMLElement | null) => void;
  onOpen: (id: string, rect: DOMRect) => void;
}): React.ReactElement {
  const refs = useRef(new Map<string, HTMLElement>());
  const headRef = useRef<HTMLDivElement>(null);
  // Each card's height when it isn't open: the open one's place among the closed ones
  const closedHeights = useRef(new Map<string, number>());
  const [placed, setPlaced] = useState<NotesLayout | null>(null);

  const layout = useCallback(() => {
    const notes: LayoutNote[] = [];
    let open: LayoutNote | null = null;
    for (const card of cards) {
      const height = refs.current.get(card.id)?.offsetHeight ?? 0;
      const rank = collapseRank(card.icon, card.detached, card.news !== "");
      const note = { id: card.id, anchor: card.anchor, height, detached: card.detached, rank };
      if (card.id === selected) open = note;
      else closedHeights.current.set(card.id, height);
      const closed = closedHeights.current.get(card.id);
      if (closed !== undefined) notes.push({ ...note, height: closed });
    }
    const floor = head === null || headRef.current === null ? 0 : headRef.current.offsetHeight + HEAD_GAP;
    const next = layoutNotes(notes, open, floor);
    setPlaced((prev) => (prev !== null && sameLayout(prev, next) ? prev : next));
  }, [cards, head, selected]);

  useLayoutEffect(layout, [layout]);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(layout);
    for (const el of refs.current.values()) observer.observe(el);
    if (headRef.current !== null) observer.observe(headRef.current);
    return () => observer.disconnect();
  }, [layout]);

  const byId = new Map(cards.map((c) => [c.id, c]));

  return (
    <div className={styles.column} role="list" aria-label="Notes">
      {head !== null && (
        <div
          role="listitem"
          ref={headRef}
          className={`${styles.card} ${styles.request}`}
          style={{ top: 0, left }}
        >
          <button type="button" className={styles.open} onClick={head.onOpen} title={`${head.text}\nOpen it in Messages`}>
            <span className={`${styles.text} ${styles.requestText}`}>{head.text}</span>
          </button>
        </div>
      )}
      {placed?.rows.map((row) => (
        <div
          key={`${row.detached ? "detached" : "row"} ${row.ids[0]}`}
          role="listitem"
          className={styles.row}
          style={{ top: row.top, left }}
          aria-label={row.detached ? "Collapsed notes, passage changed" : "Collapsed notes"}
        >
          {row.detached && (
            <span className={styles.rowLabel} title="The passages these notes were on aren't in the text any more">
              Passage changed
            </span>
          )}
          {row.ids.map((id) => {
            const card = byId.get(id);
            if (card === undefined) return null;
            const about = `${card.latest === null ? (card.by ?? "") : card.latest.by}`;
            const text = `${about === "" ? "" : `${about}: `}${card.latest?.text ?? card.note}`;
            const news = card.news === "" ? "" : ` · ${card.news}`;
            return (
              <button
                key={id}
                type="button"
                data-highlight={id}
                className={`${styles.rowIcon} ${id === hovered ? styles.hovered : ""} ${id === selected ? styles.rowIconOpen : ""} ${card.news !== "" ? styles.rowIconNew : ""}`}
                onClick={(e) => onOpen(id, e.currentTarget.getBoundingClientRect())}
                aria-expanded={id === selected}
                aria-label={`${NOTE_ICON_LABELS[card.icon]} note: ${text}${news}`}
                title={`${NOTE_ICON_LABELS[card.icon]}${news}\n${text}`}
              >
                <NoteStateIcon kind={card.icon} size={14} />
              </button>
            );
          })}
        </div>
      ))}
      {[...(placed?.lines ?? [])].map(([id, top]) => {
        const card = byId.get(id);
        if (card === undefined) return null;
        const by = card.latest?.by ?? card.by;
        const text = `${card.where === undefined ? "" : `${card.where}: `}${card.latest?.text ?? card.note}`;
        const full = `${by === null ? "" : `${by}: `}${text}`;
        return (
          <div
            key={`line ${id}`}
            role="listitem"
            data-highlight={id}
            className={`${styles.card} ${styles.line} ${id === hovered ? styles.hovered : ""}`}
            style={{ top, left, "--note-color": card.color } as React.CSSProperties}
          >
            <button
              type="button"
              className={`${styles.open} ${styles.lineOpen}`}
              onClick={(e) => onOpen(id, e.currentTarget.getBoundingClientRect())}
              aria-label={`${NOTE_ICON_LABELS[card.icon]} note: ${full}${card.news === "" ? "" : ` · ${card.news}`}`}
              title={full}
            >
              <span className={styles.icon}>
                <NoteStateIcon kind={card.icon} size={14} />
              </span>
              <span className={styles.lineText}>{text}</span>
              {card.news !== "" && <span className={styles.fresh}>New</span>}
            </button>
          </div>
        );
      })}
      {cards.map((card) => {
        const top = placed?.tops.get(card.id);
        const text = card.latest?.text ?? card.note;
        const label = `${NOTE_ICON_LABELS[card.icon]} note`;
        const by = card.latest?.by ?? card.by;
        const icon = (
          <span className={styles.icon} title={NOTE_ICON_LABELS[card.icon]}>
            <NoteStateIcon kind={card.icon} size={14} />
          </span>
        );
        return (
          <div
            key={card.id}
            role="listitem"
            ref={(el) => {
              if (el === null) refs.current.delete(card.id);
              else refs.current.set(card.id, el);
            }}
            // Hovering a card underlines its passage: MarksLayer finds it by this
            data-highlight={card.id}
            className={`${styles.card} ${card.id === hovered ? styles.hovered : ""} ${card.id === selected ? styles.selected : ""}`}
            // Hidden until measured, so cards don't show overlapping for a frame, and while collapsed
            style={{ top: top ?? card.anchor, left, visibility: top === undefined ? "hidden" : undefined, "--note-color": card.color } as React.CSSProperties}
          >
            {card.id === selected ? (
              <div ref={onSlot} className={styles.slot} />
            ) : (
              <button
                type="button"
                className={styles.open}
                onClick={(e) => onOpen(card.id, e.currentTarget.getBoundingClientRect())}
                aria-label={`${label}: ${text}${card.images === 0 ? "" : `, ${countLabel(card.images)}`}`}
              >
                {/* The icon heads the author's line, or starts the text when there's none */}
                {by !== null && (
                  <span className={styles.head}>
                    {icon}
                    <strong className={styles.by}>{by}</strong>
                  </span>
                )}
                {card.where !== undefined && <em className={styles.where}>{card.where}: </em>}
                {/* The count beside the text, not a line of its own: the card stays as short */}
                <span className={styles.body}>
                  <span className={styles.text}>
                    {by === null && icon}
                    {text}
                  </span>
                  <ScreenshotCount count={card.images} />
                </span>
                {card.latest !== null && (
                  <span className={styles.summary} title={card.latest.title}>
                    ↳ {card.latest.summary}
                    {card.latest.fresh > 0 && <span className={styles.fresh}>New</span>}
                  </span>
                )}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function sameLayout(a: NotesLayout, b: NotesLayout): boolean {
  if (a.tops.size !== b.tops.size || a.lines.size !== b.lines.size || a.rows.length !== b.rows.length) return false;
  for (const [id, top] of b.tops) if (a.tops.get(id) !== top) return false;
  for (const [id, top] of b.lines) if (a.lines.get(id) !== top) return false;
  return b.rows.every((row, i) => {
    const was = a.rows[i];
    return was?.top === row.top && was.detached === row.detached && was.ids.join() === row.ids.join();
  });
}
