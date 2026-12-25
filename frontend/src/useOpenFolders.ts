/**
 * useOpenFolders.ts — The folders open in the sidebar's Documents and Files
 * (openFolders.ts), remembered per workspace (workspaceMemory.ts).
 */

import { useCallback, useEffect, useState } from "react";
import { foldersAbove } from "./files";
import { withFolders, type OpenFolders, type SetFoldersOpen } from "./openFolders";
import { recallForWorkspace, rememberForWorkspace } from "./workspaceMemory";

const OPEN_KEY = "folio.openFolders";
// Folders remembered, the last opened last
const MAX_REMEMBERED_FOLDERS = 500;

function load(): OpenFolders {
  try {
    const saved: unknown = JSON.parse(recallForWorkspace(OPEN_KEY) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((folder): folder is string => typeof folder === "string") : []);
  } catch {
    return new Set();
  }
}

/** `shown`: the location of the document or file shown, whose folders open when it changes; or null. */
export function useOpenFolders(shown: string | null): [OpenFolders, SetFoldersOpen] {
  const [folders, setFolders] = useState(load);
  useEffect(() => rememberForWorkspace(OPEN_KEY, JSON.stringify([...folders].slice(-MAX_REMEMBERED_FOLDERS))), [folders]);

  // Only when another is shown: closing its folder afterwards must stick (set while rendering)
  const [revealed, setRevealed] = useState<string | null>(null);
  if (shown !== revealed) {
    setRevealed(shown);
    if (shown !== null) setFolders(withFolders(folders, foldersAbove(shown), true));
  }

  const setOpen = useCallback<SetFoldersOpen>((changed, open) => setFolders((prev) => withFolders(prev, changed, open)), []);
  return [folders, setOpen];
}
