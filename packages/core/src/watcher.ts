/**
 * watcher.ts — Reports changes to the markdown files of the open workspace,
 * so the renderer can refresh the document list and the open document, and
 * to marks written by other processes (the MCP server, the VS Code
 * extension), so it can repaint them.
 *
 * One recursive fs.watch on the workspace folder, one on the marks folder.
 * Bursts of events (an editor's save writes, renames and touches several
 * files) are coalesced into a single notification.
 */

import fs from "node:fs";
import path from "node:path";
import { isRecordId } from "./marks";

const MARKDOWN_EXTENSIONS = new Set([".md", ".markdown"]);
const DEBOUNCE_MS = 150;
// An agent writing code changes many files: at most two notifications a second
const FILES_INTERVAL_MS = 500;

/** Whether `filename` (relative to the workspace) is a skipped folder or in one. */
function isSkipped(filename: string, skipDirs: ReadonlySet<string>): boolean {
  return filename.split(/[\\/]/).some((part) => skipDirs.has(part));
}

/**
 * Whether a change to `filename` (relative to the workspace) can affect the
 * document list or a document. Folders have no extension, and a renamed or
 * deleted folder can take documents with it, so those count too.
 */
function isRelevant(filename: string | null, skipDirs: ReadonlySet<string>): boolean {
  if (filename === null) return true; // the platform didn't say which file
  if (isSkipped(filename, skipDirs)) return false;
  const ext = path.extname(filename.split(/[\\/]/).pop() ?? "").toLowerCase();
  return ext === "" || MARKDOWN_EXTENSIONS.has(ext);
}

/**
 * Watch `workspace`, calling `onChange` (debounced) after relevant changes,
 * and `onFilesChange` (now and then) after any outside skipped folders, for
 * the Files tab. Returns a function that stops watching.
 */
export function watchWorkspace(
  workspace: string,
  skipDirs: ReadonlySet<string>,
  onChange: () => void,
  onFilesChange?: () => void,
): () => void {
  let watcher: fs.FSWatcher | null = null;
  let timer: NodeJS.Timeout | undefined;
  let filesTimer: NodeJS.Timeout | undefined;
  const stop = () => {
    clearTimeout(timer);
    clearTimeout(filesTimer);
    watcher?.close();
    watcher = null;
  };
  try {
    watcher = fs.watch(workspace, { recursive: true }, (_event, filename) => {
      if (onFilesChange !== undefined && filesTimer === undefined && (filename === null || !isSkipped(filename, skipDirs))) {
        // Not put off by the next change, as onChange is: a long build would never show
        filesTimer = setTimeout(() => {
          filesTimer = undefined;
          onFilesChange();
        }, FILES_INTERVAL_MS);
      }
      if (!isRelevant(filename, skipDirs)) return;
      clearTimeout(timer);
      timer = setTimeout(onChange, DEBOUNCE_MS);
    });
  } catch {
    // Missing or unreadable folder: the app still works, just without live reload
    return stop;
  }
  // E.g. the workspace folder itself was deleted
  watcher.on("error", stop);
  return stop;
}

/**
 * Watch a folder of records by document (marks/, reads/; created if
 * missing), calling `onChange` (debounced) when a record was changed by
 * another process. `changedOutside` tells this process's own writes apart:
 * it reports those itself. Returns a function that stops watching.
 */
export function watchRecords(
  folder: string,
  changedOutside: (id: string) => Promise<boolean>,
  onChange: () => void,
): () => void {
  let recordsWatcher: fs.FSWatcher;
  let recordsTimer: NodeJS.Timeout | undefined;
  // Records with events since the last check; null: an event without a file name
  let pending = new Set<string | null>();

  const check = async () => {
    const ids = [...pending];
    pending = new Set();
    for (const id of ids) {
      if (id === null || (await changedOutside(id).catch(() => true))) {
        onChange();
        return;
      }
    }
  };

  try {
    fs.mkdirSync(folder, { recursive: true });
    recordsWatcher = fs.watch(folder, (_event, filename) => {
      // A record's file is its id and .json. A write goes through a temp file
      // (<id>.<hex>.tmp) and a rename, and macOS sometimes reports only the
      // temp name: it stands for its record, which check() reads
      const id = filename === null ? null : (/^(.+)\.(?:json|[0-9a-f]{8}\.tmp)$/.exec(filename)?.[1] ?? "");
      if (id !== null && !isRecordId(id)) return;
      pending.add(id);
      clearTimeout(recordsTimer);
      recordsTimer = setTimeout(() => void check(), DEBOUNCE_MS);
    });
  } catch {
    // An unwritable data folder: other processes' changes show on the next refresh
    return () => {};
  }
  recordsWatcher.on("error", () => recordsWatcher.close());
  return () => {
    clearTimeout(recordsTimer);
    recordsWatcher.close();
  };
}
