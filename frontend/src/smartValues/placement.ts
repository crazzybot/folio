/**
 * placement.ts — Where a value's card goes: under the value, or above it
 * when there's no room below, kept inside the window.
 */

const GAP = 4;
const WINDOW_MARGIN = 8;

export interface Box {
  left: number;
  top: number;
  bottom: number;
}

export function placeValueCard(
  value: Box,
  card: { width: number; height: number },
  window: { width: number; height: number },
): { left: number; top: number } {
  const left = Math.max(WINDOW_MARGIN, Math.min(value.left, window.width - WINDOW_MARGIN - card.width));
  const below = value.bottom + GAP;
  const above = value.top - GAP - card.height;
  const fitsBelow = below + card.height <= window.height - WINDOW_MARGIN;
  const top = fitsBelow || above < WINDOW_MARGIN ? Math.min(below, window.height - WINDOW_MARGIN - card.height) : above;
  return { left, top: Math.max(WINDOW_MARGIN, top) };
}
