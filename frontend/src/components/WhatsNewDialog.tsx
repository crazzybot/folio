import React, { useEffect, useId, useRef } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import type { Release } from "../../../packages/core/src/changelog";
import { RELEASES_URL } from "../whatsNew";
import styles from "./WhatsNewDialog.module.css";

interface WhatsNewDialogProps {
  /** Newest first; the first is open, the others collapsed under it. */
  releases: Release[];
  onClose: () => void;
}

// Links open in the browser (the main process sends a new window there); only web addresses
const components: Components = {
  a: ({ children, href }) =>
    href !== undefined && /^https?:\/\//i.test(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  img: ({ alt }) => (alt ? <span>{alt}</span> : null),
};

function Markdown({ text }: { text: string }): React.ReactElement {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeSanitize, defaultSchema]]} components={components} skipHtml>
      {text}
    </ReactMarkdown>
  );
}

/** "10 December 2026", in the user's locale. */
function releaseDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? date : parsed.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

/** "0.18" for a minor release, "0.18.1" for a patch: as people say it. */
function shortVersion(version: string): string {
  return version.replace(/\.0$/, "");
}

function ReleaseNotes({ release }: { release: Release }): React.ReactElement {
  return (
    <>
      {release.summary !== "" && (
        <div className={styles.summary}>
          <Markdown text={release.summary} />
        </div>
      )}
      {release.sections.map((section) => {
        const items = (
          <ul className={styles.items}>
            {section.items.map((item, i) => (
              <li key={i}>
                <Markdown text={item} />
              </li>
            ))}
          </ul>
        );
        // Fixes matter less to someone looking for what's new
        return section.title === "Fixed" ? (
          <details key={section.title} className={styles.section}>
            <summary className={styles.sectionTitle}>
              {section.title} ({section.items.length})
            </summary>
            {items}
          </details>
        ) : (
          <section key={section.title} className={styles.section}>
            <h3 className={styles.sectionTitle}>{section.title}</h3>
            {items}
          </section>
        );
      })}
    </>
  );
}

/**
 * What's new in this release (docs/design/whats-new.md): the CHANGELOG's
 * section for the running version, and those since the version last seen.
 */
export default function WhatsNewDialog({ releases, onClose }: WhatsNewDialogProps): React.ReactElement {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [latest, ...older] = releases;

  // Focus Close, and give focus back to what was focused on close
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => opener?.focus();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div className={styles.backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <header className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            {latest === undefined ? "What's new in Folio" : `What's new in Folio ${shortVersion(latest.version)}`}
          </h2>
          <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Close" title="Close (Escape)">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" strokeWidth="1.3" />
            </svg>
          </button>
        </header>

        <div className={styles.body}>
          {latest === undefined ? (
            <p className={styles.date}>No release notes in this build.</p>
          ) : (
            <>
              {latest.date !== null && <p className={styles.date}>{releaseDate(latest.date)}</p>}
              <ReleaseNotes release={latest} />
              {older.map((release) => (
                <details key={release.version} className={styles.older}>
                  <summary className={styles.olderTitle}>
                    {release.version}
                    {release.date !== null && <span className={styles.olderDate}> · {releaseDate(release.date)}</span>}
                  </summary>
                  <ReleaseNotes release={release} />
                </details>
              ))}
            </>
          )}
        </div>

        <footer className={styles.footer}>
          <a className={styles.allLink} href={RELEASES_URL} target="_blank" rel="noopener noreferrer">
            All release notes
          </a>
          <button ref={closeRef} type="button" className={styles.primaryBtn} onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
