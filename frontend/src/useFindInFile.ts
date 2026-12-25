/**
 * useFindInFile.ts — ⌘F / Ctrl+F on a file's page: the document viewer's
 * find bar (MarkdownViewer.tsx, Effect 5), over the file's text.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type React from "react";
import { clearMatches, findMatches, showMatches } from "./searchHighlight";

export interface FindInFile {
  open: boolean;
  query: string;
  setQuery: (query: string) => void;
  index: number;
  total: number;
  next: () => void;
  previous: () => void;
  close: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

/** `text` and `colored`: what the page shows, looked through again when they change. */
export function useFindInFile(
  codeRef: React.RefObject<HTMLElement | null>,
  scrollRef: React.RefObject<HTMLElement | null>,
  text: string | null,
  colored: unknown,
): FindInFile {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(-1);
  const [total, setTotal] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const ranges = useRef<Range[]>([]);
  const searched = useRef("");
  const indexRef = useRef(-1);

  const select = useCallback(
    (next: number, reveal: boolean) => {
      const current = ranges.current[next] ?? null;
      indexRef.current = next;
      setIndex(next);
      showMatches("find", ranges.current, current);
      const scroller = scrollRef.current;
      if (!reveal || current === null || scroller === null) return;
      const view = scroller.getBoundingClientRect();
      const at = current.getBoundingClientRect();
      // The find bar covers the top of the view
      if (at.top - view.top < 48 || at.bottom > view.bottom - 48) scroller.scrollTop += at.top - view.top - scroller.clientHeight / 3;
      if (at.left < view.left + 64 || at.right > view.right - 24) scroller.scrollLeft += at.left - view.left - scroller.clientWidth / 3;
    },
    [scrollRef],
  );

  useEffect(() => {
    const code = codeRef.current;
    const active = open && query !== "" && text !== null && code !== null;
    ranges.current = active ? findMatches(code, query) : [];
    setTotal(ranges.current.length);
    if (!active) {
      searched.current = "";
      indexRef.current = -1;
      setIndex(-1);
      clearMatches("find");
      return;
    }
    const count = ranges.current.length;
    if (searched.current === query) {
      // The file changed, or its colours came: the same match
      select(Math.min(indexRef.current, count - 1), false);
      return;
    }
    // Another query: its first match in view
    searched.current = query;
    const top = scrollRef.current?.getBoundingClientRect().top ?? 0;
    select(count === 0 ? -1 : Math.max(0, ranges.current.findIndex((r) => r.getBoundingClientRect().top >= top)), true);
  }, [codeRef, scrollRef, open, query, text, colored, select]);

  const step = useCallback(
    (by: number) => {
      const count = ranges.current.length;
      const from = Math.max(indexRef.current, by < 0 ? 0 : -1);
      if (count > 0) select((from + by + count) % count, true);
    },
    [select],
  );
  const next = useCallback(() => step(1), [step]);
  const previous = useCallback(() => step(-1), [step]);
  const close = useCallback(() => {
    setOpen(false);
    scrollRef.current?.focus({ preventScroll: true });
  }, [scrollRef]);

  useEffect(() => {
    const show = () => {
      setOpen(true);
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && !e.shiftKey && !e.altKey && key === "f") {
        e.preventDefault();
        show();
      } else if (open && ((mod && !e.altKey && key === "g") || e.key === "F3")) {
        e.preventDefault();
        if (e.shiftKey) previous();
        else next();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    const unsubscribe = window.markdownApi?.onFindCommand((command) => {
      if (command === "open") show();
      else if (command === "next" || command === "previous") {
        if (!open) show();
        else if (command === "next") next();
        else previous();
      }
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unsubscribe?.();
    };
  }, [open, next, previous]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => () => clearMatches("find"), []);

  return { open, query, setQuery, index, total, next, previous, close, inputRef };
}
