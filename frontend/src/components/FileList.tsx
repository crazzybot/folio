/**
 * FileList.tsx — The sidebar's Files tab (docs/design/all-files.md): the
 * workspace's folders and files as they are on disk, a folder read when it's
 * expanded, and a search by name. Documents open as documents, other files
 * on a page of their own (FilePage.tsx).
 */

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { IMAGE_TYPES } from "../../../packages/core/src/imageTypes";
import { findFiles } from "../api";
import { fileRows, foldersAbove, shownFolders } from "../files";
import { newsText } from "../threads";
import type { DocumentMeta, FileEntry, FileMatches } from "../types";
import { useFileFolders } from "../useFileFolders";
import { recallForWorkspace, rememberForWorkspace } from "../workspaceMemory";
import listStyles from "./DocumentList.module.css";
import DrawerCloseButton from "./DrawerCloseButton";
import FileIcon from "./FileIcon";
import styles from "./FileList.module.css";
import MarkdownIcon from "./MarkdownIcon";
import NoteStateIcon from "./NoteStateIcon";

const EXPANDED_KEY = "folio.expandedFileFolders";
const MAX_REMEMBERED_FOLDERS = 200;
const SEARCH_DELAY_MS = 200;
// As the document list's tree
const INDENT = 12;
const CHEVRON = 16;
const TREE_PADDING = 8;

function loadExpanded(): ReadonlySet<string> {
  try {
    const saved: unknown = JSON.parse(recallForWorkspace(EXPANDED_KEY) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((folder): folder is string => typeof folder === "string") : []);
  } catch {
    return new Set();
  }
}

interface FileListProps {
  /** Shown: files are read, and changes followed, only then. */
  active: boolean;
  tabs: React.ReactNode;
  /** In a narrow window, where the sidebar is a drawer: closes it. */
  onCollapse?: () => void;
  /** The workspace location of the document or file shown, or null. */
  selected: string | null;
  documents: readonly DocumentMeta[];
  unreadIds: ReadonlySet<string>;
  /** Notes and highlights left to look at, by document id. */
  highlightCounts: ReadonlyMap<string, number>;
  /** Notes with something new from an agent, by document id. */
  newsCounts: ReadonlyMap<string, number>;
  onOpenDocument: (id: string) => void;
  onOpenFile: (location: string) => void;
  /** The folder the sidebar is focused on, or null. */
  focus: string | null;
  onFocusChange: (folder: string | null) => void;
}

type Search = { query: string; folder: string } & ({ status: "done"; matches: FileMatches } | { status: "error" });

export default function FileList({
  active,
  tabs,
  onCollapse,
  selected,
  documents,
  unreadIds,
  highlightCounts,
  newsCounts,
  onOpenDocument,
  onOpenFile,
  focus,
  onFocusChange,
}: FileListProps): React.ReactElement {
  const root = focus ?? "";
  const byLocation = useMemo(() => new Map(documents.map((doc) => [doc.location, doc])), [documents]);

  // ── Expanded folders, remembered for the workspace ─────────────────────────
  const [expanded, setExpanded] = useState(loadExpanded);
  useEffect(() => rememberForWorkspace(EXPANDED_KEY, JSON.stringify([...expanded].slice(-MAX_REMEMBERED_FOLDERS))), [expanded]);
  // Another file opened, from anywhere: the folders it's in open (reset while rendering)
  const [revealed, setRevealed] = useState<string | null>(null);
  if (selected !== revealed) {
    setRevealed(selected);
    const above = selected === null ? [] : foldersAbove(selected).filter((folder) => !expanded.has(folder));
    if (above.length > 0) setExpanded(new Set([...expanded, ...above]));
  }
  const toggle = (folder: string, open: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (open) next.add(folder);
      else next.delete(folder);
      return next;
    });

  const { folders, error } = useFileFolders(active, useMemo(() => shownFolders(expanded, root), [expanded, root]));
  const loading = !folders.has(root);

  // ── Search by name, once typing pauses, and again when the folders change ──
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  const [lastSearch, setLastSearch] = useState<Search | null>(null);
  useEffect(() => {
    if (!active || trimmed === "") return;
    let cancelled = false;
    const timer = setTimeout(() => {
      findFiles(trimmed, root).then(
        (matches) => !cancelled && setLastSearch({ query: trimmed, folder: root, status: "done", matches }),
        () => !cancelled && setLastSearch({ query: trimmed, folder: root, status: "error" }),
      );
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, trimmed, root, folders]);
  const searching = trimmed !== "";
  // The last results stay while the next are looked for, so the list doesn't blink
  const search = searching && lastSearch?.folder === root ? lastSearch : null;
  const matches = search?.status === "done" ? search.matches : null;

  const rows = searching
    ? (matches?.files ?? []).map((entry) => ({ entry, level: 0, expanded: false }))
    : fileRows(folders, expanded, root);

  const open = (entry: FileEntry) => {
    const doc = byLocation.get(entry.location);
    if (doc !== undefined) onOpenDocument(doc.id);
    else onOpenFile(entry.location);
  };
  const activate = (row: (typeof rows)[number]) => (row.entry.kind === "folder" ? toggle(row.entry.location, !row.expanded) : open(row.entry));

  // ── Keyboard: one tab stop, arrow keys inside, as the document list ────────
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const has = (location: string | null) => rows.some((row) => row.entry.location === location);
  const tabStop = has(focusKey) ? focusKey : has(selected) ? selected : (rows[0]?.entry.location ?? null);
  const focusRow = (index: number) => {
    const el = listRef.current?.children[Math.max(0, Math.min(rows.length - 1, index))] as HTMLElement | undefined;
    el?.focus();
    el?.scrollIntoView({ block: "nearest" });
  };

  function onListKeyDown(e: React.KeyboardEvent) {
    const index = rows.findIndex((row) => row.entry.location === (document.activeElement as HTMLElement | null)?.dataset["row"]);
    const row = rows[index];
    if (row === undefined) return;
    const { location, kind } = row.entry;
    switch (e.key) {
      case "ArrowDown":
        focusRow(index + 1);
        break;
      case "ArrowUp":
        if (index === 0) inputRef.current?.focus();
        else focusRow(index - 1);
        break;
      case "Home":
        focusRow(0);
        break;
      case "End":
        focusRow(rows.length - 1);
        break;
      case "ArrowRight":
        if (kind !== "folder") return;
        if (row.expanded) focusRow(index + 1);
        else toggle(location, true);
        break;
      case "ArrowLeft": {
        if (row.expanded) {
          toggle(location, false);
          break;
        }
        const parent = rows.findIndex((r) => r.entry.location === foldersAbove(location).at(-1));
        if (searching || parent < 0) return;
        focusRow(parent);
        break;
      }
      case "Enter":
      case " ":
        activate(row);
        break;
      case "Escape":
        if (focus === null) return;
        onFocusChange(null);
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  // Keep the shown file in view, once its folders are read
  const selectedListed = !searching && has(selected);
  useEffect(() => {
    if (!active || selected === null || !selectedListed) return;
    listRef.current?.querySelector(`[data-row="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, selected, selectedListed]);

  const searchId = useId();
  return (
    <div className={listStyles.container}>
      <header className={listStyles.header}>
        {tabs}
        {onCollapse !== undefined && (
          <div className={listStyles.headerActions}>
            <DrawerCloseButton direction="left" label="Hide file list" onClick={onCollapse} />
          </div>
        )}
      </header>

      {focus !== null && (
        <div className={listStyles.focusBar}>
          <span className={listStyles.focusLabel} title={`Showing only files in ${focus}`}>
            {focus.split("/").join(" / ")}
          </span>
          <span className={listStyles.focusSpacer} />
          <button type="button" className={listStyles.focusClear} onClick={() => onFocusChange(null)} aria-label="Show all files" title="Show all files">
            <Cross />
          </button>
        </div>
      )}

      <div className={listStyles.searchWrapper}>
        <div className={listStyles.searchInputWrapper}>
          <svg className={listStyles.searchIcon} width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" strokeWidth="1.5" fill="none" />
            <line x1="10.5" y1="10.5" x2="14.5" y2="14.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            className={listStyles.searchInput}
            ref={inputRef}
            placeholder="Find a file…"
            aria-label="Find a file by name"
            aria-describedby={searchId}
            value={query}
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && search?.query === trimmed && rows[0] !== undefined && searching) {
                e.preventDefault();
                open(rows[0].entry);
              } else if (e.key === "ArrowDown" && tabStop !== null) {
                e.preventDefault();
                focusRow(rows.findIndex((row) => row.entry.location === tabStop));
              }
            }}
          />
          {query !== "" && (
            <button type="button" className={listStyles.clearBtn} style={{ right: 4 }} onClick={() => setQuery("")} aria-label="Clear search">
              <Cross />
            </button>
          )}
        </div>
        <p id={searchId} className={listStyles.searchStatus} aria-live="polite">
          {searching && search?.query !== trimmed && "Searching…"}
          {search?.query === trimmed && search.status === "error" && "Couldn't search files"}
          {search?.query === trimmed &&
            matches !== null &&
            (matches.more
              ? `The first ${matches.files.length} files: type more to narrow them`
              : `${matches.files.length} ${matches.files.length === 1 ? "file" : "files"}`)}
        </p>
      </div>

      <div className={listStyles.listBody} role="region" aria-label="File entries">
        {!searching && error !== null && (
          <div className={listStyles.errorArea} role="alert">
            <p className={listStyles.errorMessage}>⚠ {error}</p>
          </div>
        )}
        {!searching && loading && error === null && (
          <div className={listStyles.statusArea} aria-live="polite" aria-busy="true">
            <span className={listStyles.spinner} aria-hidden="true" />
            <span>Loading files…</span>
          </div>
        )}
        {!searching && !loading && error === null && rows.length === 0 && (
          <div className={listStyles.emptyArea}>
            <p>No files here.</p>
          </div>
        )}
        {rows.length > 0 && (
          <ul ref={listRef} className={listStyles.list} role={searching ? "listbox" : "tree"} aria-label="Files" onKeyDown={onListKeyDown}>
            {rows.map((row) => {
              const { entry } = row;
              const folder = entry.kind === "folder";
              const doc = byLocation.get(entry.location);
              const unread = doc !== undefined && unreadIds.has(doc.id);
              const marks = doc === undefined ? 0 : (highlightCounts.get(doc.id) ?? 0);
              const news = doc === undefined ? 0 : (newsCounts.get(doc.id) ?? 0);
              const isSelected = entry.location === selected;
              return (
                <li
                  key={entry.location}
                  data-row={entry.location}
                  role={searching ? "option" : "treeitem"}
                  {...(searching ? {} : { "aria-level": row.level + 1 })}
                  {...(folder ? { "aria-expanded": row.expanded } : {})}
                  aria-selected={isSelected}
                  aria-label={[
                    entry.name,
                    ...(searching ? [entry.location] : []),
                    ...(entry.ignored ? ["ignored by git"] : []),
                    ...(unread ? ["unread"] : []),
                    ...(marks > 0 ? [`${marks} ${marks === 1 ? "highlight" : "highlights"}`] : []),
                    ...(news > 0 ? [newsText(news).toLowerCase()] : []),
                  ].join(" — ")}
                  title={entry.ignored ? `${entry.location} (ignored by git)` : entry.location}
                  tabIndex={entry.location === tabStop ? 0 : -1}
                  className={`${listStyles.entry} ${folder ? listStyles.folderEntry : ""} ${isSelected ? listStyles.entrySelected : ""} ${entry.ignored ? styles.ignored : ""}`}
                  style={searching ? undefined : { paddingLeft: TREE_PADDING + row.level * INDENT + (folder ? 0 : CHEVRON) }}
                  onFocus={() => setFocusKey(entry.location)}
                  onClick={() => activate(row)}
                >
                  {folder ? (
                    <svg
                      className={`${listStyles.chevron} ${row.expanded ? listStyles.chevronOpen : ""}`}
                      width="16"
                      height="16"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      aria-hidden="true"
                    >
                      <path d="M6 4l4 4-4 4" strokeWidth="1.2" />
                    </svg>
                  ) : doc !== undefined ? (
                    <MarkdownIcon className={listStyles.entryIcon} />
                  ) : (
                    <FileIcon image={isImage(entry.name)} className={styles.icon} />
                  )}
                  <span className={listStyles.entryTitle}>{entry.name}</span>
                  {searching && <span className={styles.folder}>{foldersAbove(entry.location).at(-1)}</span>}
                  {unread && <span className={listStyles.unreadDot} title="New or changed since you read it" aria-hidden="true" />}
                  {news > 0 && (
                    <span className={listStyles.agentNews} title={newsText(news)} aria-hidden="true">
                      <NoteStateIcon kind="answered" size={12} />
                    </span>
                  )}
                  {marks > 0 && (
                    <span className={listStyles.marksCount} aria-hidden="true">
                      <span className={listStyles.marksDot} />
                      {marks}
                    </span>
                  )}
                  {folder && (
                    <button
                      type="button"
                      className={listStyles.rowAction}
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onFocusChange(entry.location);
                      }}
                      aria-label={`Focus on ${entry.location}`}
                      title="Focus on folder"
                    >
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
                        <circle cx="8" cy="8" r="5.5" />
                        <circle cx="8" cy="8" r="2" />
                      </svg>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function isImage(name: string): boolean {
  const dot = name.lastIndexOf(".");
  return dot >= 0 && name.slice(dot).toLowerCase() in IMAGE_TYPES;
}

function Cross(): React.ReactElement {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" focusable="false">
      <line x1="1" y1="1" x2="9" y2="9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="9" y1="1" x2="1" y2="9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
