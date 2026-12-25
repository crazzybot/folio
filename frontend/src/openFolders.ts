/**
 * openFolders.ts — The folders open in the sidebar, the same ones in
 * Documents and in Files, so changing tabs keeps the reader's place.
 * useOpenFolders.ts keeps them.
 *
 * They're folders as on disk. A row of Documents can stand for several
 * ("api / v2", documentTree.ts): it's open when all of them are.
 */

import { foldersAbove } from "./files";

export type OpenFolders = ReadonlySet<string>;

/** Opens or closes `folders`. */
export type SetFoldersOpen = (folders: readonly string[], open: boolean) => void;

/**
 * `current` with `folders` opened, and those above them, which Documents may
 * not show; or closed. The same set when nothing changes.
 */
export function withFolders(current: OpenFolders, folders: readonly string[], open: boolean): OpenFolders {
  const changed = (open ? folders.flatMap((folder) => [...foldersAbove(folder), folder]) : folders).filter((folder) => current.has(folder) !== open);
  if (changed.length === 0) return current;
  const next = new Set(current);
  for (const folder of changed) {
    if (open) next.add(folder);
    else next.delete(folder);
  }
  return next;
}
