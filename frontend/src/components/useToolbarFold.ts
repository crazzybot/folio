import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type React from "react";

/** Room the path keeps before a button folds: about a file name. */
const MIN_PATH_WIDTH = 120;
/** Extra room needed to unfold, so a window at the edge doesn't flicker. */
const SLACK = 8;

/**
 * How many of a header's foldable steps are folded, from the room its path
 * (`[aria-label="Document path"]`, which takes what the buttons leave) has
 * left. `widths` is what folding each step gives the path, in folding
 * order. The fewest steps fold that leave the path a file name's room; all
 * of them, when even that isn't enough.
 */
export function useToolbarFold(headerRef: React.RefObject<HTMLElement | null>, widths: readonly number[]): number {
  const [folded, setFolded] = useState(0);
  // The count the header shows now: what the path's width was measured with
  const shown = useRef(0);
  useLayoutEffect(() => {
    shown.current = folded;
  }, [folded]);

  const fit = useCallback(() => {
    const path = headerRef.current?.querySelector<HTMLElement>('[aria-label="Document path"]');
    if (!path) return;
    const total = (n: number) => widths.slice(0, n).reduce((sum, w) => sum + w, 0);
    const now = Math.min(shown.current, widths.length);
    // The path's width with nothing folded, then with each step folded in turn
    const unfolded = path.clientWidth - total(now);
    let n = 0;
    while (n < widths.length && unfolded + total(n) < MIN_PATH_WIDTH + (n < now ? SLACK : 0)) n++;
    setFolded(n);
  }, [headerRef, widths]);

  // The path's width changes with the window, the sidebar and outline, and
  // the buttons (Send's count coming and going)
  useLayoutEffect(() => {
    const path = headerRef.current?.querySelector<HTMLElement>('[aria-label="Document path"]');
    if (!path) return;
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(path);
    return () => observer.disconnect();
  }, [headerRef, fit]);

  return Math.min(folded, widths.length);
}
