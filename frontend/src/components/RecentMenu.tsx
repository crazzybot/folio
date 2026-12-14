import React, { useEffect, useLayoutEffect, useState } from "react";
import { replyTime } from "../threads";
import MarkdownIcon from "./MarkdownIcon";
import menuStyles from "./Menu.module.css";
import styles from "./RecentMenu.module.css";
import StatusIcon from "./StatusIcon";
import { useMenuButton } from "./useMenuButton";

export interface RecentItem {
  id: string;
  title: string;
  /** The folder it's in, "" at the workspace's top. */
  folder: string;
  /** Its file's name, with the extension. */
  filename: string;
  /** Its status, which gives the row its icon, as in the document list. */
  status: string | null;
  /** The heading of the section the reader left it in, if any. */
  section: string | null;
  /** When it was last read (ISO-8601); null when that isn't known. */
  readAt: string | null;
  /** Changed since it was read. */
  unread: boolean;
}

interface RecentMenuProps {
  /** The documents read lately, the most recent first, without the one shown. */
  items: readonly RecentItem[];
  /** Go back to a document, where the reader left it. */
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
  /** ⌃Tab / Ctrl+Tab, named in the button's tooltip; null where there's none (the browser keeps it). */
  shortcut: string | null;
  buttonClassName?: string | undefined;
}

const MENU_WIDTH = 400;
/** The least space between the menu and the window's edge. */
const EDGE = 8;

function ClockIcon(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" aria-hidden="true">
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.5V8l2.5 1.5" />
    </svg>
  );
}

/**
 * The toolbar's Recent menu (recent-documents.md): the documents read
 * lately, each opening where the reader left it. A row is a group of two
 * items, the document and its ✕ (←/→ between them, ↑/↓ between rows).
 * ⌃Tab opens it with the previous document first, and moves down it while
 * it's open.
 */
export default function RecentMenu({ items, onOpen, onRemove, shortcut, buttonClassName }: RecentMenuProps): React.ReactElement {
  const { open, close, show, rootRef, menuId, buttonProps, menuProps } = useMenuButton({ rows: true });

  // Under the button, kept inside the window: on a phone the button is
  // near the left and the menu as wide as the window allows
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

  // ⌃Tab / Ctrl+Tab, or Go → Recent Documents… in the desktop app (which
  // takes the key itself): open the menu, or go down it
  useEffect(() => {
    const next = () => {
      if (!open) {
        show();
        return;
      }
      const rows = [...(rootRef.current?.querySelectorAll<HTMLElement>(`.${styles.open}`) ?? [])];
      const at = rows.findIndex((el) => el.closest('[role="group"]')?.contains(document.activeElement) === true);
      rows[(at + 1) % rows.length]?.focus();
    };
    function onKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        next();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    const unsubscribe = window.markdownApi?.onFindCommand((command) => {
      if (command === "recent") next();
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      unsubscribe?.();
    };
  }, [open, show, rootRef]);

  const label = "Recent documents";
  return (
    <div className={menuStyles.root} ref={rootRef}>
      <button {...buttonProps} className={buttonClassName} aria-label={label} title={shortcut === null ? label : `${label} (${shortcut})`}>
        <ClockIcon />
      </button>

      {open && (
        <div {...menuProps} aria-labelledby={`${menuId}-heading`} className={`${menuStyles.menu} ${styles.menu}`} style={place}>
          <div id={`${menuId}-heading`} className={menuStyles.heading}>
            Recent
          </div>
          {items.length === 0 && <div className={styles.empty}>Documents you read show here, to come back to where you were.</div>}
          {items.map((item) => (
            <div key={item.id} role="group" aria-label={item.title} className={`${styles.row} ${styles.entry}`}>
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={`${menuStyles.item} ${styles.open}`}
                title={`${item.title}\n${item.folder === "" ? "" : `${item.folder}/`}${item.filename}`}
                onClick={() => {
                  close(false);
                  onOpen(item.id);
                }}
              >
                <span className={styles.icon}>{item.status === null ? <MarkdownIcon /> : <StatusIcon status={item.status} />}</span>
                <span className={styles.text}>
                  <span className={styles.titleLine}>
                    <span className={styles.title}>{item.title}</span>
                    {item.unread && <span className={styles.unread} title="Changed since you read it" aria-label="changed" />}
                    {item.readAt !== null && (
                      <span className={styles.time} title={`Read ${new Date(item.readAt).toLocaleString()}`}>
                        {replyTime(item.readAt)}
                      </span>
                    )}
                  </span>
                  <span className={styles.place}>
                    <span className={styles.path}>
                      {item.folder !== "" && <span className={styles.in}>{item.folder}</span>}
                      <span className={styles.file}>
                        {item.folder !== "" && "/"}
                        {item.filename}
                      </span>
                    </span>
                    {item.section !== null && <span className={styles.in}>§ {item.section}</span>}
                  </span>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={`${menuStyles.item} ${styles.remove}`}
                aria-label={`Remove ${item.title} from Recent`}
                title="Remove from Recent"
                onClick={(e) => {
                  // Focus goes on to the next row, or the one above for the last
                  const row = e.currentTarget.closest('[role="group"]');
                  const other = row?.nextElementSibling ?? row?.previousElementSibling;
                  other?.querySelector<HTMLElement>(`.${styles.open}`)?.focus();
                  onRemove(item.id);
                }}
              >
                <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" aria-hidden="true">
                  <path d="M2 2l6 6M8 2l-6 6" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
