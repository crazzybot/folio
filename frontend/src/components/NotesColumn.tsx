import React, { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { NoteIconKind } from "../noteIcons";
import { NOTE_ICON_LABELS } from "../noteIcons";
import type { LatestMessage } from "../threads";
import NoteStateIcon from "./NoteStateIcon";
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
  /** With replies: the latest message, shown in place of the note. */
  latest: LatestMessage | null;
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

const HEAD = "__request";

/** Room between two cards. */
const GAP = 8;

/**
 * Where each card goes: level with its passage, or under the card above it
 * when they'd overlap. Never above its passage. In the order of `cards`,
 * which is the order of their passages.
 */
export function stackCards(
  anchors: readonly number[],
  heights: readonly number[],
  gap = GAP,
): number[] {
  const tops: number[] = [];
  let bottom = -Infinity;
  anchors.forEach((anchor, i) => {
    const top = Math.max(anchor, bottom + gap);
    tops.push(top);
    bottom = top + (heights[i] ?? 0);
  });
  return tops;
}

/**
 * The notes column: a card for each note, beside the text. Laid out in two
 * passes, as cards' heights depend on their text: placed at their anchors,
 * measured, then moved down where they'd overlap. Again whenever a card's
 * height changes: the selected card holds the whole thread and the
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
  const [tops, setTops] = useState<ReadonlyMap<string, number> | null>(null);

  const layout = useCallback(() => {
    // The request's card first, at the top: the notes go under it when they'd overlap
    const ids = [...(head === null ? [] : [HEAD]), ...cards.map((c) => c.id)];
    const anchors = [...(head === null ? [] : [0]), ...cards.map((c) => c.anchor)];
    const heights = ids.map((id) => refs.current.get(id)?.offsetHeight ?? 0);
    const placed = stackCards(anchors, heights);
    const next = new Map(ids.map((id, i) => [id, placed[i] ?? anchors[i] ?? 0]));
    setTops((prev) => (prev !== null && sameTops(prev, next) ? prev : next));
  }, [cards, head]);

  useLayoutEffect(layout, [layout, selected]);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(layout);
    for (const el of refs.current.values()) observer.observe(el);
    return () => observer.disconnect();
  }, [layout, selected]);

  return (
    <div className={styles.column} role="list" aria-label="Notes">
      {head !== null && (
        <div
          role="listitem"
          ref={(el) => {
            if (el === null) refs.current.delete(HEAD);
            else refs.current.set(HEAD, el);
          }}
          className={`${styles.card} ${styles.request}`}
          style={{ top: tops?.get(HEAD) ?? 0, left, visibility: tops?.has(HEAD) === true ? undefined : "hidden" }}
        >
          <button type="button" className={styles.open} onClick={head.onOpen} title={`${head.text}\nOpen it in Messages`}>
            <span className={`${styles.text} ${styles.requestText}`}>{head.text}</span>
          </button>
        </div>
      )}
      {cards.map((card) => {
        const top = tops?.get(card.id);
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
            // Hidden until measured, so cards don't show overlapping for a frame
            style={{ top: top ?? card.anchor, left, visibility: top === undefined ? "hidden" : undefined, "--note-color": card.color } as React.CSSProperties}
          >
            {card.id === selected ? (
              <div ref={onSlot} className={styles.slot} />
            ) : (
              <button
                type="button"
                className={styles.open}
                onClick={(e) => onOpen(card.id, e.currentTarget.getBoundingClientRect())}
                aria-label={`${label}: ${text}`}
              >
                {/* The icon heads the author's line, or starts the text when there's none */}
                {by !== null && (
                  <span className={styles.head}>
                    {icon}
                    <strong className={styles.by}>{by}</strong>
                  </span>
                )}
                {card.where !== undefined && <em className={styles.where}>{card.where}: </em>}
                <span className={styles.text}>
                  {by === null && icon}
                  {text}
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

function sameTops(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
  if (a.size !== b.size) return false;
  for (const [id, top] of b) if (a.get(id) !== top) return false;
  return true;
}
