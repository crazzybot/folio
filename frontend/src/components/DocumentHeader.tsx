import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { statusNew, statusText } from "../status";
import { newReplies } from "../threads";
import { hiddenProperties } from "../frontMatter";
import { unitKind, unitsByFolder } from "../frameworks";
import type { UnitApproval } from "../frameworks";
import type { FrontMatter } from "../frontMatter";
import { useFrontMatterPrefs } from "../readerPrefs";
import type { TaskItem } from "../taskList";
import type { DocumentMeta, DocumentNote } from "../types";
import ChangesBanner, { changedParts } from "./ChangesBanner";
import type { ChangesBannerProps } from "./ChangesBanner";
import DocumentNoteIcon from "./DocumentNoteIcon";
import DocumentProperties from "./DocumentProperties";
import type { FrontMatterProps } from "./DocumentProperties";
import StatusIcon from "./StatusIcon";
import TaskProgress from "./TaskProgress";
import UnitParts from "./UnitParts";
import styles from "./DocumentHeader.module.css";

interface DocumentHeaderProps {
  /** The scroll container the header is at the top of. */
  containerRef: React.RefObject<HTMLElement | null>;
  doc: DocumentMeta | undefined;
  documents: readonly DocumentMeta[];
  onOpenDocument?: ((id: string, anchor: string | null) => void) | undefined;
  note?: DocumentNote | undefined;
  onEditNote?: ((from: HTMLElement) => void) | undefined;
  /** Approve the unit the document is part of (frameworks.ts). */
  unitApproval?: UnitApproval | undefined;
  /** The document's front matter, opened from the properties strip; null when it has none. */
  frontMatter: FrontMatter | null;
  /** What changed since the document was read, while that's shown. */
  changes?: ChangesBannerProps | undefined;
  /** Notes not found in the current text that still need the user (unplacedFirst in sending.ts). */
  notFound: number;
  /** Where the marks layer lists the highlights not found in the text: in the header, and in its details under the document bar while open. */
  onUnplacedSlot: (el: HTMLDivElement | null) => void;
  onPinnedSlot: (el: HTMLDivElement | null) => void;
  /** The left of the document bar, where the summary shows once the header is scrolled past (document-bar.md). */
  summarySlot: HTMLElement | null;
  /** The document's tasks as rendered, for the task count's menu. */
  listTasks?: (() => TaskItem[]) | undefined;
  /** Scroll to a task chosen in that menu. */
  onOpenTask?: ((index: number) => void) | undefined;
  /** This Round… in the task menu, once every task is done (round-summary.md). */
  onShowRound?: (() => void) | undefined;
}

/** A resolved note is done with: the header doesn't show it (DocumentProperties). */
function shownNote(note: DocumentNote | undefined): DocumentNote | undefined {
  return note?.state === "resolved" ? undefined : note;
}

/**
 * The header has a summary to show in the document bar once it's scrolled
 * past: a status, a task count, an open note on the document, news, or
 * the unit the document is part of.
 */
export function hasPinnedSummary(
  doc: DocumentMeta | undefined,
  note: DocumentNote | undefined,
  changes: ChangesBannerProps | undefined,
  notFound: number,
  inUnit = false,
): boolean {
  return inUnit || (doc?.meta?.status ?? null) !== null || doc?.meta?.tasks !== undefined || shownNote(note) !== undefined || changes !== undefined || notFound > 0;
}

/**
 * The summary's details would show more than its line: a note, news,
 * people, tags, front matter the strip doesn't show, or a unit's other
 * parts. Without any, the line is the properties strip itself, and has
 * nothing to open.
 */
export function hasPinnedDetails(
  doc: DocumentMeta | undefined,
  note: DocumentNote | undefined,
  frontMatter: FrontMatter | null,
  changes: ChangesBannerProps | undefined,
  notFound: number,
  inUnit = false,
): boolean {
  const meta = doc?.meta;
  return (
    inUnit ||
    shownNote(note) !== undefined ||
    changes !== undefined ||
    notFound > 0 ||
    (meta?.people.length ?? 0) > 0 ||
    (meta?.tags.length ?? 0) > 0 ||
    (frontMatter !== null && hiddenProperties(frontMatter, meta !== undefined) > 0)
  );
}

/**
 * Above the document's text: its properties (status, date, people, tags,
 * the user's note), then what happened to it, in one card: the sections
 * that changed since it was read, and the highlights no longer found in
 * it. Once the header is scrolled out of view, a one-line summary of it
 * shows in the document bar, left of the document's buttons: the status is
 * always in sight, and a highlight that went missing doesn't go unnoticed
 * further down. The whole header opens in a sheet under the bar, when it
 * has more to show than the line; when it hasn't, the line is the header's
 * own properties strip.
 */
export default function DocumentHeader({
  containerRef,
  doc,
  documents,
  onOpenDocument,
  note,
  onEditNote,
  unitApproval,
  frontMatter,
  changes,
  notFound,
  onUnplacedSlot,
  onPinnedSlot,
  summarySlot,
  listTasks,
  onOpenTask,
  onShowRound,
}: DocumentHeaderProps): React.ReactElement {
  // One choice for the header and the details under the document bar
  const frontMatterPrefs = useFrontMatterPrefs();
  const frontMatterProps: FrontMatterProps | undefined = frontMatter === null ? undefined : { frontMatter, ...frontMatterPrefs };
  const headerRef = useRef<HTMLDivElement>(null);
  // A spec-kit feature's or OpenSpec change's document: its unit, for the line above the properties and in the bar
  const unitLocation = doc?.framework?.unit;
  const units = useMemo(() => (unitLocation === undefined ? null : unitsByFolder(documents)), [unitLocation, documents]);
  const unit = unitLocation === undefined ? undefined : units?.get(unitLocation);

  const summary = hasPinnedSummary(doc, note, changes, notFound, unit !== undefined);
  // The header is above the top of the view (not merely below its bottom)
  const [scrolledPast, setScrolledPast] = useState(false);
  // The details under the document bar, open for this document
  const docKey = doc?.id ?? "";
  const [openFor, setOpenFor] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const header = headerRef.current;
    if (container === null || header === null || !summary) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry === undefined) return;
        const top = entry.rootBounds?.top ?? container.getBoundingClientRect().top;
        const past = !entry.isIntersecting && entry.boundingClientRect.bottom <= top;
        setScrolledPast(past);
        // Back at the header: the details close
        if (!past) setOpenFor(null);
      },
      { root: container },
    );
    observer.observe(header);
    return () => observer.disconnect();
  }, [containerRef, summary]);

  const pinned = summary && scrolledPast;
  const details = hasPinnedDetails(doc, note, frontMatter, changes, notFound, unit !== undefined);
  const open = pinned && details && openFor === docKey;
  const setOpen = (value: boolean) => setOpenFor(value ? docKey : null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenFor(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const status = doc?.meta?.status ?? null;
  const openNote = shownNote(note);
  const repliesNew = openNote === undefined ? 0 : newReplies(openNote).length;
  const { named, others } = changedParts(changes?.changes ?? null);
  const sections = [...named.map(({ heading }) => heading.text), ...others];

  return (
    <>
      {pinned &&
        summarySlot !== null &&
        createPortal(
          <div className={styles.bar} role="region" aria-label="Document summary">
            {/* At the bar's left edge, where it stays open or closed. Open, the
                whole header is in the sheet: the line would only repeat it */}
            {details && (
              <button
                type="button"
                className={styles.toggle}
                onClick={() => setOpen(!open)}
                aria-expanded={open}
                aria-label={open ? "Hide details" : "Show details"}
                title={open ? "Hide details" : "Show details"}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                  <path d={open ? "M2.5 7.5 6 4l3.5 3.5" : "M2.5 4.5 6 8l3.5-3.5"} strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            {!details && doc !== undefined && (
              <DocumentProperties
                className={styles.lineProperties}
                doc={doc}
                documents={documents}
                onOpenDocument={onOpenDocument}
                note={note}
                onEditNote={onEditNote}
                frontMatter={frontMatterProps}
                listTasks={listTasks}
                onShowRound={onShowRound}
                onOpenTask={onOpenTask}
              />
            )}
            {open && <span className={styles.detailsLabel}>Document details</span>}
            {details && !open && (
              <div className={styles.row}>
                {unit !== undefined && (
                  // Which feature or change this is; its other parts are in the details
                  <button
                    type="button"
                    className={styles.unitName}
                    onClick={() => setOpen(true)}
                    title={`${unitKind(unit)} ${unit.name}: its other documents`}
                  >
                    {unit.name}
                  </button>
                )}
                {status !== null && doc?.meta !== undefined && (
                  // Opens the note on the document, as the status in the header does
                  <button
                    type="button"
                    className={`${styles.status} ${styles.statusButton}`}
                    onClick={(e) => onEditNote?.(e.currentTarget)}
                    disabled={onEditNote === undefined}
                    aria-haspopup="dialog"
                    title={statusNew(status, openNote) ? "The status your note asked for: open the note" : "Suggest a status change"}
                  >
                    <StatusIcon status={status} className={styles.statusIcon} />
                    <span className={styles.statusText}>{statusText(doc.meta)}</span>
                    {statusNew(status, openNote) && <span className={styles.new}>New</span>}
                  </button>
                )}
                {doc?.meta?.tasks !== undefined && <TaskProgress tasks={doc.meta.tasks} listTasks={listTasks} onOpenTask={onOpenTask} onShowRound={onShowRound} />}
                {openNote !== undefined && (
                  <button
                    type="button"
                    className={`${styles.noteIcon} ${repliesNew > 0 ? styles.noteIconNew : ""}`}
                    onClick={(e) => onEditNote?.(e.currentTarget)}
                    disabled={onEditNote === undefined}
                    aria-haspopup="dialog"
                    aria-label="Open your note on this document"
                    title={repliesNew > 0 ? (repliesNew === 1 ? "A new reply to your note" : `${repliesNew} new replies to your note`) : (openNote.text ?? "Your note on this document")}
                  >
                    <DocumentNoteIcon size={14} />
                  </button>
                )}
                {changes !== undefined && (
                  <span className={styles.changed}>
                    <span className={styles.dot} aria-hidden="true" />
                    <span className={styles.changedText}>
                      {sections.length > 0 ? `Changed: ${sections.join(", ")}` : "Changed"}
                    </span>
                  </span>
                )}
                {notFound > 0 && (
                  <button type="button" className={styles.notFound} onClick={() => setOpen(true)}>
                    {notFound === 1 ? "1 note not found" : `${notFound} notes not found`}
                  </button>
                )}
              </div>
            )}
            {open && (
              <div className={styles.sheet}>
                <div className={styles.details}>
                  {doc !== undefined && unit !== undefined && (
                    <UnitParts
                      className={styles.detailsUnit}
                      doc={doc}
                      unit={unit}
                      documents={documents}
                      onOpenDocument={onOpenDocument}
                      approval={unitApproval}
                    />
                  )}
                  {doc !== undefined && (
                    <DocumentProperties
                      className={`${styles.detailsProperties} ${unit === undefined ? "" : styles.afterUnit}`}
                      doc={doc}
                      documents={documents}
                      onOpenDocument={onOpenDocument}
                      note={note}
                      onEditNote={onEditNote}
                      frontMatter={frontMatterProps}
                      listTasks={listTasks}
                      onShowRound={
                        onShowRound &&
                        (() => {
                          setOpen(false);
                          onShowRound();
                        })
                      }
                      onOpenTask={(index) => {
                        setOpen(false);
                        onOpenTask?.(index);
                      }}
                    />
                  )}
                  <div className={styles.news}>
                    {changes !== undefined && (
                      <ChangesBanner
                        {...changes}
                        onOpenSection={(heading) => {
                          setOpen(false);
                          changes.onOpenSection(heading);
                        }}
                      />
                    )}
                    <div ref={onPinnedSlot} />
                  </div>
                </div>
              </div>
            )}
          </div>,
          summarySlot,
        )}
      <div ref={headerRef} className={styles.header}>
        {doc !== undefined && unit !== undefined && (
          <UnitParts doc={doc} unit={unit} documents={documents} onOpenDocument={onOpenDocument} approval={unitApproval} />
        )}
        {doc !== undefined && (
          <DocumentProperties
            className={unit === undefined ? undefined : styles.afterUnit}
            doc={doc}
            documents={documents}
            onOpenDocument={onOpenDocument}
            note={note}
            onEditNote={onEditNote}
            frontMatter={frontMatterProps}
            listTasks={listTasks}
            onShowRound={onShowRound}
            onOpenTask={onOpenTask}
          />
        )}
        <div className={styles.newsColumn}>
          <div className={styles.news}>
            {changes !== undefined && <ChangesBanner {...changes} />}
            <div ref={onUnplacedSlot} />
          </div>
        </div>
      </div>
    </>
  );
}
