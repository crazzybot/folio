import React, { useLayoutEffect, useRef, useState } from "react";
import MarkdownIcon from "./MarkdownIcon";
import styles from "./Breadcrumb.module.css";

interface BreadcrumbProps {
  /** Relative document path, e.g. "samples/code-demo.md", or null for none. */
  location: string | null;
  /** Focus the document list on a folder of the path ("docs/api"); folders aren't clickable without it. */
  onFolderClick?: (folder: string) => void;
  /** The heading of the section being read, after the file name (docs/design/outline-dropdown.md §4). */
  section?: string | null;
  /** Opens the outline; the section isn't clickable without it. */
  onSectionClick?: (() => void) | undefined;
  /** The file's icon; Markdown's unless given. */
  icon?: React.ReactNode;
}

// The narrowest the section is cut to, its separator included, before it's left out
const SECTION_MIN_WIDTH = 16 + 80;

/**
 * Folder › folder › file path, as in the VS Code editor header.
 *
 * When the path is wider than the header, the leading folders collapse into
 * a single "…" (its tooltip shows them) so the folders nearest the document
 * and the filename stay readable. Item widths come from an invisible copy
 * of the full path, re-measured on resize.
 *
 * Clicking a folder focuses the document list on it (Focus on Folder).
 *
 * After the file name, the section being read, as VS Code's breadcrumbs end
 * in the symbol. It gives way to the folders' collapse first, then is cut
 * with an ellipsis, then left out; the file name goes last.
 */
export default function Breadcrumb({ location, onFolderClick, section = null, onSectionClick, icon }: BreadcrumbProps): React.ReactElement {
  const parts = location !== null ? location.split("/") : [];
  const filename = parts[parts.length - 1] ?? "";
  const folders = parts.slice(0, -1);

  const containerRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [sectionFits, setSectionFits] = useState(true);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const measure = measureRef.current;
    if (!container || !measure) return;

    function fit() {
      if (!container || !measure) return;
      // Measure row children: [ellipsis, ...folders, file, section?]
      const widths = Array.from(measure.children, (el) => (el as HTMLElement).offsetWidth);
      const sectionWidth = section === null ? 0 : (widths.pop() ?? 0);
      const ellipsisWidth = widths[0] ?? 0;
      const folderWidths = widths.slice(1, -1);
      const fileWidth = widths[widths.length - 1] ?? 0;

      let total = fileWidth + sectionWidth + folderWidths.reduce((sum, w) => sum + w, 0);
      let hidden = 0;
      while (hidden < folderWidths.length && total > container.clientWidth) {
        if (hidden === 0) total += ellipsisWidth;
        total -= folderWidths[hidden] ?? 0;
        hidden++;
      }
      setHiddenCount(hidden);
      // Then the section shrinks (CSS), down to its narrowest, then goes
      setSectionFits(total - sectionWidth + Math.min(sectionWidth, SECTION_MIN_WIDTH) <= container.clientWidth);
    }

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    return () => observer.disconnect();
  }, [location, section]);

  const hiddenFolders = folders.slice(0, hiddenCount);
  const visibleFolders = folders.slice(hiddenCount);

  return (
    <nav className={styles.breadcrumb} ref={containerRef} aria-label="Document path">
      {location !== null && (
        <>
          {/* Invisible full-width copy used only for measuring */}
          <div className={styles.measure} ref={measureRef} aria-hidden="true">
            <FolderItem name="…" />
            {folders.map((name, i) => (
              <FolderItem key={i} name={name} />
            ))}
            <FileItem name={filename} icon={icon} />
            {section !== null && <SectionItem name={section} />}
          </div>

          {hiddenFolders.length > 0 && (
            <FolderItem name="…" title={hiddenFolders.join("/")} />
          )}
          {visibleFolders.map((name, i) => {
            const folder = folders.slice(0, hiddenCount + i + 1).join("/");
            return (
              <FolderItem
                key={hiddenCount + i}
                name={name}
                onClick={onFolderClick && (() => onFolderClick(folder))}
                title={onFolderClick && `Show only documents in ${folder}`}
              />
            );
          })}
          <FileItem name={filename} title={location} icon={icon} />
          {section !== null && sectionFits && <SectionItem name={section} onClick={onSectionClick} />}
        </>
      )}
    </nav>
  );
}

// ─── Items ────────────────────────────────────────────────────────────────────

interface FolderItemProps {
  name: string;
  title?: string | undefined;
  onClick?: (() => void) | undefined;
}

function FolderItem({ name, title, onClick }: FolderItemProps): React.ReactElement {
  return (
    <span className={styles.item} title={title}>
      {onClick ? (
        <button type="button" className={`${styles.folder} ${styles.folderBtn}`} onClick={onClick}>
          {name}
        </button>
      ) : (
        <span className={styles.folder}>{name}</span>
      )}
      <svg className={styles.separator} width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="1.2" fill="none" />
      </svg>
    </span>
  );
}

function FileItem({ name, title, icon }: { name: string; title?: string; icon?: React.ReactNode }): React.ReactElement {
  return (
    <span className={`${styles.item} ${styles.fileItem}`} title={title}>
      {icon ?? <MarkdownIcon className={styles.icon} />}
      <span className={styles.file}>{name}</span>
    </span>
  );
}

function SectionItem({ name, onClick }: { name: string; onClick?: (() => void) | undefined }): React.ReactElement {
  return (
    <span className={`${styles.item} ${styles.sectionItem}`}>
      <svg className={styles.separator} width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="1.2" fill="none" />
      </svg>
      {onClick ? (
        <button
          type="button"
          className={`${styles.section} ${styles.folderBtn}`}
          onClick={onClick}
          aria-label={`Section: ${name}. Show outline`}
          title={`${name}: show the outline`}
        >
          {name}
        </button>
      ) : (
        <span className={styles.section} title={name}>
          {name}
        </span>
      )}
    </span>
  );
}
