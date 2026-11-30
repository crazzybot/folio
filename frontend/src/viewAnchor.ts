/**
 * viewAnchor.ts — The text at the middle of the document's view, to bring
 * back there after the layout changes under it. Showing notes inline, beside
 * the text or as icons only makes the document longer or shorter, and the
 * same scroll position would show another part of it
 * (docs/design/notes-column.md §4).
 */

/** Blocks of the document's own text, for when no character is at the middle. */
const TEXT_BLOCKS = "h1, h2, h3, h4, h5, h6, p, li, dt, dd, table, pre";
/** Inline notes and other additions that aren't the document's text. */
const SKIP = "[data-marks-skip]";

export interface ViewAnchor {
  /** At the top of the document: kept there. */
  atTop: boolean;
  /** A character of the text, or a block where there's none at the middle. */
  range: Range;
  /** Its top, from the middle of the view. */
  offset: number;
}

function isText(article: HTMLElement, node: Node): boolean {
  const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return el !== null && article.contains(el) && el.closest(SKIP) === null;
}

/** The character at a point of the text, if there's one. */
function characterAt(article: HTMLElement, x: number, y: number): Range | null {
  const caret = document.caretRangeFromPoint?.(x, y) ?? null;
  if (caret === null || caret.startContainer.nodeType !== Node.TEXT_NODE || !isText(article, caret.startContainer)) return null;
  const text = caret.startContainer as Text;
  if (text.length === 0) return null;
  const range = document.createRange();
  const start = Math.min(caret.startOffset, text.length - 1);
  range.setStart(text, start);
  range.setEnd(text, start + 1);
  return range;
}

/** The block across `y`, or the first one below it. */
function blockAt(article: HTMLElement, y: number): Range | null {
  let block: Element | undefined;
  for (const el of article.querySelectorAll(TEXT_BLOCKS)) {
    if (el.closest(SKIP) !== null) continue;
    const rect = el.getBoundingClientRect();
    if (rect.bottom < y) continue;
    if (rect.top > y) {
      block ??= el;
      break;
    }
    // Across it: a block nested in it may be closer
    block = el;
  }
  if (block === undefined) return null;
  const range = document.createRange();
  range.selectNodeContents(block);
  return range;
}

function middleOf(container: HTMLElement): number {
  const box = container.getBoundingClientRect();
  return box.top + container.clientHeight / 2;
}

/** The text at the middle of `container`'s view, or null when there's none. */
export function viewAnchor(container: HTMLElement, article: HTMLElement): ViewAnchor | null {
  const middle = middleOf(container);
  const text = article.getBoundingClientRect();
  const range = characterAt(article, text.left + text.width / 2, middle) ?? blockAt(article, middle);
  if (range === null) return null;
  return { atTop: container.scrollTop === 0, range, offset: range.getBoundingClientRect().top - middle };
}

/** Scroll `container` to bring `anchor` back where it was; false if its text is gone. */
export function restoreViewAnchor(container: HTMLElement, article: HTMLElement, anchor: ViewAnchor): boolean {
  if (!isText(article, anchor.range.startContainer)) return false;
  if (anchor.atTop) {
    container.scrollTop = 0;
    return true;
  }
  container.scrollTop += anchor.range.getBoundingClientRect().top - middleOf(container) - anchor.offset;
  return true;
}
