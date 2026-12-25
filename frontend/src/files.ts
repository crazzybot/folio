/**
 * files.ts — The Files tab's logic (docs/design/all-files.md): the rows of
 * the tree, a file's address in the app, and how its page names it.
 */

import type { FileEntry } from "./types";

/** A folder's entries, by its location; null when it couldn't be read. */
export type Folders = ReadonlyMap<string, readonly FileEntry[] | null>;

export interface FileRow {
  entry: FileEntry;
  level: number;
  expanded: boolean;
}

/** The rows under `root`: each folder's entries, and those of its expanded folders below them. */
export function fileRows(folders: Folders, expanded: ReadonlySet<string>, root: string): FileRow[] {
  const rows: FileRow[] = [];
  const add = (folder: string, level: number) => {
    for (const entry of folders.get(folder) ?? []) {
      const open = entry.kind === "folder" && expanded.has(entry.location);
      rows.push({ entry, level, expanded: open });
      if (open) add(entry.location, level + 1);
    }
  };
  add(root, 0);
  return rows;
}

/** The folders whose entries are shown: `root`, and the expanded ones all of whose parents are too. */
export function shownFolders(expanded: ReadonlySet<string>, root: string): string[] {
  const shown = [...expanded].filter((folder) => {
    if (root !== "" && !folder.startsWith(`${root}/`)) return false;
    return foldersAbove(folder).every((above) => above.length <= root.length || expanded.has(above));
  });
  return [root, ...shown.sort()];
}

/** The folders a location is in, the outermost first: "a/b/c.ts" is in "a" and "a/b". */
export function foldersAbove(location: string): string[] {
  const parts = location.split("/");
  return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("/"));
}

/**
 * A file's address in the app. The path is a parameter: as part of the
 * address, "a.ts" would look like one of the app's own files to whatever
 * serves the page.
 */
export function fileAddress(location: string): string {
  return `/file?path=${encodeURIComponent(location)}`;
}

/** The file an address shows, or null when it isn't a file's. */
export function fileFromAddress({ pathname, search }: { pathname: string; search: string }): string | null {
  if (pathname !== "/file") return null;
  return new URLSearchParams(search).get("path") || null;
}

/** "840 bytes", "12.5 KB", "3 MB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  const [value, unit] = bytes < 1024 * 1024 ? [bytes / 1024, "KB"] : bytes < 1024 ** 3 ? [bytes / 1024 ** 2, "MB"] : [bytes / 1024 ** 3, "GB"];
  return `${value < 100 ? Number(value.toFixed(1)) : Math.round(value)} ${unit}`;
}

// Files whose name, or an extension highlight.js doesn't have as an alias, says their language
const BY_NAME: Record<string, string> = { dockerfile: "bash", makefile: "makefile", gemfile: "ruby", rakefile: "ruby", ".gitignore": "bash", ".env": "ini" };
const BY_EXTENSION: Record<string, string> = { mts: "typescript", cts: "typescript", vue: "xml", svelte: "xml", astro: "xml", jsonc: "json", json5: "json", lock: "yaml", env: "ini", cfg: "ini", conf: "ini", h: "c" };

/** What highlight.js may call the language of a file named `name`; null when nothing says. */
export function languageOf(name: string): string | null {
  const lower = name.toLowerCase();
  const byName = BY_NAME[lower];
  if (byName !== undefined) return byName;
  const dot = lower.lastIndexOf(".");
  if (dot < 0) return null;
  const extension = lower.slice(dot + 1);
  return BY_EXTENSION[extension] ?? extension;
}

/** The lines of `text`, as an editor counts them: a last line break doesn't start another. */
export function countLines(text: string): number {
  const breaks = text.match(/\r\n|\r|\n/g)?.length ?? 0;
  return /[\r\n]$/.test(text) ? breaks : breaks + 1;
}
