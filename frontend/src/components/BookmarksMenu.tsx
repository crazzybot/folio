import React, { useEffect, useLayoutEffect, useState } from "react";
import type { BookmarkedDocument } from "../bookmarks";
import type { BookmarkHeading } from "../types";
import { BookmarkIcon } from "./HeaderIcons";
import menuStyles from "./Menu.module.css";
import recentStyles from "./RecentMenu.module.css";
import styles from "./BookmarksMenu.module.css";
import { useMenuButton } from "./useMenuButton";

interface BookmarksMenuProps {
  /** The bookmarked documents, in list order. */
  documents: readonly BookmarkedDocument[];
  /** Open a document at the top (heading null), or at a bookmarked heading. */
  onOpen: (docId: string, heading: BookmarkHeading | null) => void;
  onRemove: (docId: string, bookmarkId: string) => void;
  /** ⇧⌘B / Ctrl+Shift+B, named in the button's tooltip; null where there's none (the browser keeps it). */
  shortcut: string | null;
  /** ⌘D / Ctrl+D, which the empty menu says bookmarks a document. */
  bookmarkShortcut: string;
  buttonClassName?: string | undefined;
}

const MENU_WIDTH = 340;
/** The least space between the menu and the window's edge. */
const EDGE = 8;

/** Two bookmarks, one behind the other: the list of them. */
function BookmarksIcon(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 1.5h7v11" />
      <path d="M3 3.5h7v11l-3.5-2.6L3 14.5z" />
    </svg>
  );
}

/**
 * The title bar's Bookmarks menu (marks-dropdown.md §4): every bookmark in
 * the listed documents, a document by its title and folder with its
 * bookmarked headings under it. A row is a group of two items, the place
 * and its ✕ (←/→ between them, ↑/↓ between rows), as in Recent.
 */
export default function BookmarksMenu({
  documents,
  onOpen,
  onRemove,
  shortcut,
  bookmarkShortcut,
  buttonClassName,
}: BookmarksMenuProps): React.ReactElement {
  const { open, close, show, rootRef, menuId, buttonProps, menuProps } = useMenuButton({ rows: true });

  // Under the button, kept inside the window, as Recent is
  const [place, setPlace] = useState<React.CSSProperties>({});
  useLayoutEffect(() => {
    const button = rootRef.current?.querySelector("button");
    if (!open || button == null) return;
    const rect = button.getBoundingClientRect();
    const width = Math.min(MENU_WIDTH, window.innerWidth - 2 * EDGE);
    const top = rect.bottom + 4;
    setPlace({
      top,
      left: Math.max(EDGE, Math.min(rect.left, window.innerWidth - width - EDGE)),
      width,
      maxHeight: Math.max(120, window.innerHeight - top - 16),
    });
  }, [open, rootRef]);

  // ⇧⌘B / Ctrl+Shift+B, or Go → Bookmarks… in the desktop app: open or close
  // it. Not in the browser, which keeps the key for its bookmarks bar
  useEffect(() => {
    if (shortcut === null) return;
    const toggle = () => (open ? close(true) : show());
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.code === "KeyB") {
        e.preventDefault();
        toggle();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    const unsubscribe = window.markdownApi?.onFindCommand((command) => {
      if (command === "bookmarks") toggle();
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unsubscribe?.();
    };
  }, [shortcut, open, close, show]);

  function row(key: string, label: string, content: React.ReactNode, title: string, onSelect: () => void, remove: (() => void) | null) {
    return (
      <div key={key} role="group" aria-label={label} className={recentStyles.row}>
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          className={`${menuStyles.item} ${recentStyles.open}`}
          title={title}
          onClick={() => {
            close(false);
            onSelect();
          }}
        >
          {content}
        </button>
        {remove !== null && (
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={`${menuStyles.item} ${recentStyles.remove}`}
            aria-label={`Remove the bookmark on ${label}`}
            title="Remove bookmark"
            onClick={(e) => {
              // Focus goes on to the next row, or the one above for the last
              const group = e.currentTarget.closest('[role="group"]');
              const other = group?.nextElementSibling ?? group?.previousElementSibling;
              other?.querySelector<HTMLElement>(`.${recentStyles.open}`)?.focus();
              remove();
            }}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" aria-hidden="true">
              <path d="M2 2l6 6M8 2l-6 6" />
            </svg>
          </button>
        )}
      </div>
    );
  }

  const label = "Bookmarks";
  return (
    <div className={menuStyles.root} ref={rootRef}>
      <button {...buttonProps} className={buttonClassName} aria-label={label} title={shortcut === null ? label : `${label} (${shortcut})`}>
        <BookmarksIcon />
      </button>

      {open && (
        <div {...menuProps} aria-labelledby={`${menuId}-heading`} className={`${menuStyles.menu} ${recentStyles.menu}`} style={place}>
          <div id={`${menuId}-heading`} className={menuStyles.heading}>
            Bookmarks
          </div>
          {documents.length === 0 && (
            <div className={recentStyles.empty}>
              No bookmarks yet. Press {bookmarkShortcut} to bookmark a document, or the{" "}
              <span className={styles.inlineIcon} aria-label="bookmark">
                <BookmarkIcon filled={false} />
              </span>{" "}
              by a heading.
            </div>
          )}
          {documents.flatMap(({ doc, bookmark, headings }) => {
            const slash = doc.location.lastIndexOf("/");
            const folder = slash < 0 ? "" : doc.location.slice(0, slash);
            return [
              row(
                doc.id,
                doc.title,
                <span className={styles.line}>
                  <span className={styles.mark} aria-hidden="true">
                    {bookmark !== undefined && <BookmarkIcon filled />}
                  </span>
                  <span className={recentStyles.title}>{doc.title}</span>
                  {folder !== "" && <span className={recentStyles.folder}>{folder}</span>}
                </span>,
                folder === "" ? doc.title : `${folder}/ · ${doc.title}`,
                () => onOpen(doc.id, null),
                bookmark === undefined ? null : () => onRemove(doc.id, bookmark.id),
              ),
              ...headings.map((b) =>
                row(
                  `${doc.id}:${b.id}`,
                  `${b.heading.text} in ${doc.title}`,
                  <span className={`${styles.line} ${styles.heading}`}>
                    <span className={recentStyles.title}>{b.heading.text}</span>
                  </span>,
                  `${doc.title} › ${b.heading.text}`,
                  () => onOpen(doc.id, b.heading),
                  () => onRemove(doc.id, b.id),
                ),
              ),
            ];
          })}
        </div>
      )}
    </div>
  );
}
