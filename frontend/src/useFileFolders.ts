/**
 * useFileFolders.ts — The entries of the folders the Files tab shows, read
 * from the server as folders are expanded, and again when files change. Only
 * while the tab is shown: an agent writing code changes files all the time.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchFolder, onFilesChange } from "./api";
import type { Folders } from "./files";
import type { FileEntry } from "./types";

export interface FileFolders {
  folders: Folders;
  /** Why the root couldn't be read. */
  error: string | null;
}

/** Runs `callback` when files or the scan's settings (skipped folders, depth) change. */
export function useFilesChange(active: boolean, callback: () => void): void {
  useEffect(() => {
    if (!active) return;
    const offFiles = onFilesChange(callback);
    const offWorkspace = window.markdownApi?.onWorkspaceChange(callback);
    return () => {
      offFiles();
      offWorkspace?.();
    };
  }, [active, callback]);
}

/** `shown`: the folders to read, the root first. */
export function useFileFolders(active: boolean, shown: readonly string[]): FileFolders {
  const [folders, setFolders] = useState<Folders>(new Map());
  const [failed, setFailed] = useState<ReadonlyMap<string, string>>(new Map());
  // Raised when files change: a folder read before that is read again
  const [version, setVersion] = useState(0);
  const readAt = useRef(new Map<string, number>());
  useFilesChange(active, useCallback(() => setVersion((v) => v + 1), []));

  // Changes aren't followed while the tab is hidden: everything is read again after
  useEffect(() => {
    const read = readAt.current;
    return () => read.clear();
  }, [active]);

  // One string, so a new array with the same folders reads nothing again
  const key = shown.join("\0");
  useEffect(() => {
    if (!active) return;
    for (const folder of key.split("\0")) {
      if (readAt.current.get(folder) === version) continue;
      const settle = (entries: FileEntry[] | null, message: string | null) => {
        // A later read of it has arrived already
        if ((readAt.current.get(folder) ?? -1) > version) return;
        readAt.current.set(folder, version);
        setFolders((prev) => new Map(prev).set(folder, entries));
        setFailed((prev) => {
          if (message === null && !prev.has(folder)) return prev;
          const next = new Map(prev);
          if (message === null) next.delete(folder);
          else next.set(folder, message);
          return next;
        });
      };
      fetchFolder(folder).then(
        (entries) => settle(entries, null),
        (err: unknown) => settle(null, err instanceof Error ? err.message : "Couldn't read the folder"),
      );
    }
  }, [active, key, version]);

  return { folders, error: failed.get(shown[0] ?? "") ?? null };
}
