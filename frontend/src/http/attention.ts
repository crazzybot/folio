/**
 * attention.ts — A browser tab asking for attention when an agent answers
 * while the user looks elsewhere (docs/design/folio-server.md): its title
 * starts with a dot until the tab is shown again. The desktop app has
 * notifications and the Dock's badge for this.
 */

import { useEffect } from "react";

const MARK = "● ";

/** Mark `doc`'s title while it's hidden and `news` is new; cleared when it's shown. */
export function markTitle(doc: Pick<Document, "title" | "hidden">, news: string | null): void {
  if (news === null || !doc.hidden || doc.title.startsWith(MARK)) return;
  doc.title = MARK + doc.title;
}

export function clearTitle(doc: Pick<Document, "title">): void {
  if (doc.title.startsWith(MARK)) doc.title = doc.title.slice(MARK.length);
}

/** In a tab (`on`): mark the title for each new line of news while it's hidden. */
export function useTabAttention(on: boolean, news: string | null): void {
  useEffect(() => {
    if (on) markTitle(document, news);
  }, [on, news]);
  useEffect(() => {
    if (!on) return;
    const onVisible = () => {
      if (!document.hidden) clearTitle(document);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [on]);
}
