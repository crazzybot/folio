import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type React from "react";

/** Extra room needed to unfold, so a window at the edge doesn't flicker. */
const SLACK = 8;

/**
 * How many of a bar's foldable steps are folded, from the room left to the
 * element that takes what the buttons leave (`room`, a selector within the
 * bar). `widths` is what folding each step gives that element, in folding
 * order. The fewest steps fold that leave it `minWidth`; all of them, when
 * even that isn't enough. `shownBar`: whether the bar is on the page; it may
 * come and go.
 */
export function useToolbarFold(
  barRef: React.RefObject<HTMLElement | null>,
  room: string,
  minWidth: number,
  widths: readonly number[],
  shownBar = true,
): number {
  const [folded, setFolded] = useState(0);
  // The count the bar shows now: what the room was measured with
  const shown = useRef(0);
  useLayoutEffect(() => {
    shown.current = folded;
  }, [folded]);

  const fit = useCallback(() => {
    const target = barRef.current?.querySelector<HTMLElement>(room);
    if (!target) return;
    const total = (n: number) => widths.slice(0, n).reduce((sum, w) => sum + w, 0);
    const now = Math.min(shown.current, widths.length);
    // Its width with nothing folded, then with each step folded in turn
    const unfolded = target.clientWidth - total(now);
    let n = 0;
    while (n < widths.length && unfolded + total(n) < minWidth + (n < now ? SLACK : 0)) n++;
    setFolded(n);
  }, [barRef, room, minWidth, widths]);

  // Its width changes with the window, the sidebar and outline, and the
  // buttons (Send's count coming and going)
  useLayoutEffect(() => {
    const target = shownBar ? barRef.current?.querySelector<HTMLElement>(room) : null;
    if (!target) return;
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(target);
    return () => observer.disconnect();
  }, [barRef, room, fit, shownBar]);

  return Math.min(folded, widths.length);
}
