import React from "react";
import styles from "./SidebarTabs.module.css";

export type SidebarView = "documents" | "files" | "marks";

const TABS: { view: SidebarView; label: string }[] = [
  { view: "documents", label: "Documents" },
  { view: "files", label: "Files" },
  { view: "marks", label: "Marks" },
];

interface SidebarTabsProps {
  view: SidebarView;
  onChange: (view: SidebarView) => void;
  /** New and changed documents, shown after Documents ("Documents · 4"); none when 0. */
  unread?: number;
  /** Whether there's a Files tab: not in the live demo. */
  files: boolean;
}

/** Documents | Files | Marks: the switch at the top of the sidebar, in place of its title. */
export default function SidebarTabs({ view, onChange, unread = 0, files }: SidebarTabsProps): React.ReactElement {
  const tabs = TABS.filter((tab) => tab.view !== "files" || files);
  return (
    <div className={styles.tabs} role="tablist" aria-label="Sidebar">
      {tabs.map((tab) => (
        <button
          key={tab.view}
          type="button"
          role="tab"
          className={`${styles.tab} ${tab.view === view ? styles.tabOn : ""}`}
          aria-selected={tab.view === view}
          onClick={() => onChange(tab.view)}
          onKeyDown={(e) => {
            // ← → move between the tabs, round from the last to the first
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const next = tabs[(tabs.indexOf(tab) + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
            if (next === undefined) return;
            onChange(next.view);
            (e.currentTarget.parentElement?.querySelector(`[data-view="${next.view}"]`) as HTMLElement | null)?.focus();
          }}
          data-view={tab.view}
          tabIndex={tab.view === view ? 0 : -1}
        >
          {tab.label}
          {tab.view === "documents" && unread > 0 && (
            <span className={styles.unread} title={`${unread} unread`}>
              <span className={styles.unreadCount} aria-hidden="true">
                {" · "}
                {unread}
              </span>
              <span className={styles.unreadDot} aria-hidden="true" />
              <span className={styles.srOnly}>
                {" · "}
                {unread} unread
              </span>
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
