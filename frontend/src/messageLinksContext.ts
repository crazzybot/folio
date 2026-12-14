/**
 * messageLinksContext.ts — What links in messages can open, given by the app
 * to every note, reply and answer it shows (MessageText.tsx). Without it
 * they open nothing. Paths in a document's inline code and its links to
 * source files use it too (CodeReference.tsx).
 */

import { createContext } from "react";
import type { DocumentTarget } from "./messageLinks";
import type { LineRange } from "./sourceLines";

export interface MessageLinks {
  /** Workspace locations to document ids. */
  idsByLocation: ReadonlyMap<string, string>;
  resolve: (href: string) => DocumentTarget | null;
  onOpenDocument: (id: string, anchor: string | null, lines?: LineRange) => void;
  /** Files that aren't documents, in the editor: the desktop app only. */
  code?: {
    /** The editor by name; null when there's none to open code in. */
    editor: string | null;
    /** The absolute path of a file in the workspace, or null. */
    find: (location: string) => Promise<string | null>;
    open: (location: string, line?: number) => Promise<void>;
  };
}

export const MessageLinksContext = createContext<MessageLinks | null>(null);
