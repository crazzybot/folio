import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { UnitApproval } from "../frameworks";
import { useHref } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkFrontmatter from "remark-frontmatter";
import rehypeHighlight from "rehype-highlight";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import type { Options as RehypeHighlightOptions } from "rehype-highlight";
import type { Components, ExtraProps, Options as MarkdownOptions } from "react-markdown";
import type { Recipients } from "../agents";
import { workspaceFileUrl } from "../api";
import { fullWindowCaption } from "../fullWindowCaption";

const desktopApi = window.markdownApi;
import { resolveImageSrc, resolveLink } from "../links";
import type { ImageSource, LinkTarget } from "../links";
import { onHistoryLeave, readingPositionOf, rememberReadingPosition, restoreReadingPosition } from "../readingPosition";
import type { ReadingPosition } from "../readingPosition";
import { restoreViewAnchor, viewAnchor } from "../viewAnchor";
import type { ViewAnchor } from "../viewAnchor";
import rehypeHeadingIds from "../headingIds";
import rehypeSmartValues from "../smartValues/rehypeSmartValues";
import MarkdownCode from "./SmartValue";
import { clearMatches, findMatches, showMatches } from "../searchHighlight";
import type { HeadCard } from "./NotesColumn";
import MarksLayer from "./MarksLayer";
import { findBookmark, headingIdentities, sameHeading } from "../bookmarks";
import type { MarkFocus } from "./MarksLayer";
import type { Bookmark, BookmarkHeading, DocumentNote, Highlight, HighlightColor, NoteState, Round, TextAnchor } from "../types";
import FindBar from "./FindBar";
import Outline from "./Outline";
import MarksDropdown from "./MarksDropdown";
import { documentMarks } from "../documentMarks";
import type { OutlineDropdown, OutlineHeading } from "./Outline";
import type { DocumentMeta } from "../types";

// Register only the languages we need (tree-shakeable subset)
import langJson from "highlight.js/lib/languages/json";
import langPython from "highlight.js/lib/languages/python";
import langJavascript from "highlight.js/lib/languages/javascript";
import langTypescript from "highlight.js/lib/languages/typescript";
import langGo from "highlight.js/lib/languages/go";
import langC from "highlight.js/lib/languages/c";
import langCpp from "highlight.js/lib/languages/cpp";
import langXml from "highlight.js/lib/languages/xml"; // covers html

import "../syntax.css";
import remarkMathDollars from "../mathDollars";
import { loadRehypeKatex, loadedRehypeKatex, mayContainMath } from "../katexLoader";
import type { RehypeKatex } from "../katexLoader";
import remarkObsidian from "../obsidian";
import { isCounted, unplacedFirst } from "../sending";
import { readTasks, taskBoxes } from "../taskList";
import { frontMatterProperties } from "../frontMatter";
import DocumentHeader from "./DocumentHeader";
import type { ChangesBannerProps } from "./ChangesBanner";
import MermaidDiagram from "./MermaidDiagram";
import DiagramViewer from "./DiagramViewer";
import ExpandButton from "./ExpandButton";
import type { Located } from "../marksView";
import type { ElsewhereHint } from "./AgentElsewhere";
import styles from "./MarkdownViewer.module.css";
// After the module CSS: document styles override the base rules by order
import "../documentStyles.css";

interface MarkdownViewerProps {
  /** The document's buttons, at the right of the document bar over the text (document-bar.md). */
  toolbar?: React.ReactNode;
  /** The document bar, where the buttons measure the room they leave (`[data-bar-room]`). */
  barRef?: React.RefObject<HTMLDivElement | null>;
  /** Shown instead of "Select a document" when there's nothing to select: a workspace with no documents. */
  emptyState?: React.ReactNode;
  content: string | null;
  /** Id of the document `content` belongs to; lags `selectedId` while the next one loads. */
  contentId?: string | null;
  loading: boolean;
  error: string | null;
  selectedId: string | null;
  /** The current in-document anchor (without the leading '#'), or null/empty. */
  anchor?: string | null;
  /** Identifies the current history entry; changes on every navigation. */
  navigationKey?: string;
  /** Where the reader left this history entry, to return there (Back/Forward), or null. */
  restorePosition?: ReadingPosition | null;
  /** Set to a function that remembers where the reader is, for the app to call before it navigates. */
  rememberPositionRef?: React.MutableRefObject<(() => void) | null>;
  /** Where the reader left a document, and the heading of the section they were in (the Recent menu). */
  onLeave?: (docId: string, position: ReadingPosition, section: string | null) => void;
  /** This Round… in the header's task menu, once every task is done; undefined outside a git repository (round-summary.md). */
  onShowRound?: (() => void) | undefined;
  /** Called when the user clicks an in-document '#...' link. */
  onAnchorClick?: (anchorId: string) => void;
  /** All workspace documents — used to resolve links between documents. */
  documents?: DocumentMeta[];
  /** Workspace-relative paths of the images, for ![[image.png]] embeds. */
  attachments?: string[];
  /** Workspace-relative path of the displayed document (base for relative links). */
  currentLocation?: string | null;
  /** Called when the user clicks a link to another workspace document. */
  onOpenDocument?: (id: string, anchor: string | null) => void;
  /** The note on the shown document as a whole, shown in its metadata header. */
  documentNote?: DocumentNote | undefined;
  /** Open the document note editor under `from` (clicking the status or the note in the header). */
  onEditDocumentNote?: (from: HTMLElement) => void;
  /** Approve a spec-kit feature or OpenSpec change from its line in the header. */
  unitApproval?: UnitApproval | undefined;
  /** What changed since the document was read, while that's shown in its header. */
  changes?: ChangesBannerProps | undefined;
  /** Search text to highlight in the document ("" for none). */
  searchQuery?: string;
  /** A search match to scroll to once its document is shown. */
  searchFocus?: SearchFocus | null;
  /**
   * The outline (docs/design/outline-dropdown.md): `pinned` asks for the
   * column beside the text, which the notes column's room comes before
   * (`onOutlineDockedChange` tells whether it's shown); else, or while it
   * isn't, it's a drop-down under `anchorRef`, shown while `open`.
   */
  outline?: {
    pinned: boolean;
    open: boolean;
    onClose: () => void;
    anchorRef: OutlineDropdown["anchorRef"];
    /** The drop-down's pin; none where the window is too narrow for the column. */
    onPinnedChange?: ((pinned: boolean) => void) | undefined;
  };
  onOutlineDockedChange?: (docked: boolean) => void;
  /**
   * The document's marks as a drop-down under `anchorRef`, shown while
   * `open` (docs/design/marks-dropdown.md). Picking a highlight or the note
   * on the document is the app's to open, its thread with it.
   */
  marksMenu?: {
    open: boolean;
    onClose: () => void;
    anchorRef: React.RefObject<HTMLElement | null>;
    onOpenHighlight: (id: string) => void;
    onOpenNote: () => void;
  };
  /** The heading of the section being read, for the path; null above the first. */
  onSectionChange?: (section: { id: string; text: string } | null) => void;
  /** Show notes in the text under their passages, not only as margin icons (docs/design/inline-notes.md). */
  inlineNotes?: boolean;
  /**
   * Show notes in a column beside the text (docs/design/notes-column.md);
   * inline instead while the view is too narrow for it, which
   * `onNotesShownInline` tells.
   */
  notesBeside?: boolean;
  /** The latest request about the document: a card at the top of the notes column (request-answers.md). */
  requestCard?: HeadCard | null;
  onNotesShownInline?: (inline: boolean) => void;
  /** The shown document's highlights and bookmarks. */
  highlights?: readonly Highlight[];
  bookmarks?: readonly Bookmark[];
  /** A mark to scroll to once its document is shown (Marks view). */
  markFocus?: (MarkFocus & { docId: string }) | null;
  /** Changes to the shown document's marks; without them, nothing can be highlighted or bookmarked. */
  markHandlers?: MarkHandlers;
  /** The shown document's highlights as the viewer placed them (the rest can't be). */
  onLocatedChange?: (located: Located) => void;
  /** Colour chips and cards on values in inline code (Display menu → Smart values; smart-values.md). */
  smartValues?: boolean;
}

export interface MarkHandlers {
  add: (anchor: TextAnchor, color: HighlightColor) => Promise<Highlight | null>;
  recolor: (id: string, color: HighlightColor) => void;
  setNote: (id: string, note: string | null) => void;
  remove: (id: string) => void;
  /** A note's place in the review loop (docs/design/sending-notes.md). */
  setLoop: (id: string, changes: { state?: NoteState; private?: boolean | null }) => void;
  /** The user's reply to a note, and that they saw its thread (docs/design/agent-integration.md). */
  /** `choice`: the option of an agent's decision the reply picks. */
  reply: (id: string, text: string, choice?: number) => void;
  /** `choice`: undefined keeps the reply's pick, null takes it out. */
  editReply: (id: string, replyId: string, text: string, choice?: number | null) => void;
  deleteReply: (id: string, replyId: string) => void;
  markSeen: (id: string) => void;
  toggleHeadingBookmark: (heading: BookmarkHeading) => void;
  /** Where a note's passage is now: the headings above it (placing-notes.md). */
  setSection?: (id: string, section: BookmarkHeading[]) => void;
  /** The agent's passage, found in the text: the highlight's new quote. */
  takePassage?: (id: string, replacement: Pick<TextAnchor, "quote" | "position">) => void;
  /** The document's latest rounds, for when a note was sent. */
  rounds?: readonly Round[] | undefined;
  /** The agents in a review loop on the document, by name ("Claude Code"); null when none is. */
  sendTo?: string | null;
  /** The session Send goes to, of those that take the document's notes: a menu picks it when there are several. */
  recipients?: Recipients | null;
  /** Agents in a loop on other folders only: the note editors say so. */
  elsewhere?: ElsewhereHint | null;
  /** Save a highlight's note (undefined: unchanged) and send it to `sendTo` on its own. */
  saveAndSend?: (id: string, note: string | null | undefined) => void;
  /** Save the user's reply to a highlight's note (replyId null: a new one) and send the note to `sendTo` on its own. */
  replyAndSend?: (id: string, reply: { text: string; replyId: string | null; choice?: number | null }) => void;
}

/** "Scroll to the `occurrence`-th match in `docId`"; a new `nonce` asks again. */
export interface SearchFocus {
  docId: string;
  occurrence: number;
  nonce: number;
}

// ---------------------------------------------------------------------------
// Links
// Every <a> (markdown or raw HTML) is classified when rendered: anchors scroll
// within the document, workspace links open that document, external links
// get an icon and open in the browser, unresolvable ones are marked.
// ---------------------------------------------------------------------------

interface LinkHandlers {
  resolve: (href: string) => LinkTarget | null;
  resolveImage: (src: string) => ImageSource | null;
  onAnchor: (anchor: string) => void;
  onOpenDocument: (id: string, anchor: string | null) => void;
}

const LinkContext = createContext<LinkHandlers | null>(null);

/** Let the browser handle modified clicks (new tab / window / download). */
function isPlainClick(e: React.MouseEvent): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

function MarkdownLink({
  href,
  children,
  node: _node,
  ...rest
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & ExtraProps): React.ReactElement {
  const handlers = useContext(LinkContext);
  const target = href !== undefined && handlers ? handlers.resolve(href) : null;
  // A document's app URL, as the router writes it ("#/doc/…" in the live demo)
  const documentHref = useHref(
    target?.kind === "document"
      ? `/doc/${encodeURIComponent(target.id)}${target.anchor ? `#${target.anchor}` : ""}`
      : "/",
  );

  if (target === null || handlers === null) {
    return <a href={href} {...rest}>{children}</a>;
  }

  switch (target.kind) {
    case "external":
      return (
        <a
          {...rest}
          href={target.href}
          target="_blank"
          rel="noopener noreferrer"
          title={rest.title ?? target.href}
        >
          {children}
          <ExternalLinkIcon />
        </a>
      );

    case "anchor":
      return (
        <a
          {...rest}
          href={`#${target.anchor}`}
          onClick={(e) => {
            e.preventDefault();
            handlers.onAnchor(target.anchor);
          }}
        >
          {children}
        </a>
      );

    case "document":
      return (
        <a
          {...rest}
          // A real app URL, so modified clicks and "copy link" still work
          href={documentHref}
          onClick={(e) => {
            if (!isPlainClick(e)) return;
            e.preventDefault();
            handlers.onOpenDocument(target.id, target.anchor);
          }}
        >
          {children}
        </a>
      );

    case "file": {
      const name = target.location.slice(target.location.lastIndexOf("/") + 1);
      if (!target.openable) {
        return (
          <a
            {...rest}
            className={styles.missingLink}
            title={`Folio doesn't open ${name.slice(name.lastIndexOf("."))} files from documents: ${target.location}`}
            aria-disabled="true"
            onClick={(e) => e.preventDefault()}
          >
            {children}
          </a>
        );
      }
      // Desktop: the main process opens it in its default app (safe types
      // only). Live demo: the demo's bundle serves it, in a new tab.
      if (desktopApi) {
        return (
          <a
            {...rest}
            href={`#${encodeURIComponent(target.location)}`}
            title={rest.title ?? `Open ${name}`}
            onClick={(e) => {
              e.preventDefault();
              void desktopApi.openLinkedFile(target.location);
            }}
          >
            {children}
            <ExternalLinkIcon label="(opens in another app)" />
          </a>
        );
      }
      return (
        <a {...rest} href={workspaceFileUrl(target.location)} target="_blank" rel="noopener noreferrer" title={rest.title ?? `Open ${name}`}>
          {children}
          <ExternalLinkIcon label="(opens in a new tab)" />
        </a>
      );
    }

    case "missing":
      return (
        <a
          {...rest}
          className={styles.missingLink}
          title={`Not found in workspace: ${target.location}`}
          aria-disabled="true"
          onClick={(e) => e.preventDefault()}
        >
          {children}
        </a>
      );
  }
}

function ExternalLinkIcon({ label = "(opens in browser)" }: { label?: string }): React.ReactElement {
  return (
    <svg
      className={styles.externalIcon}
      width="10"
      height="10"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-label={label}
      role="img"
    >
      <path d="M12 9v4.5a1 1 0 0 1-1 1H2.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1H7" />
      <path d="M10 1.5h4.5V6" />
      <path d="M14.5 1.5L7 9" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Images
// Relative paths resolve against the document's folder, like links, and are
// loaded from the workspace. Images that can't be shown leave a labelled
// placeholder instead of a broken-image icon. An image opens in the whole
// window, like a diagram: double-click it, or hover it and click the expand
// button.
// ---------------------------------------------------------------------------

// Smaller images (icons, badges) don't get the expand button: it would cover them
const EXPANDABLE_MIN_SIZE = 48;

/** The heading of the section at the middle of the view: the last one above it. */
function sectionAt(container: HTMLElement, article: HTMLElement): string | null {
  const middle = container.getBoundingClientRect().top + container.clientHeight / 2;
  let section: string | null = null;
  for (const heading of article.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")) {
    if (heading.closest("[data-marks-skip]") !== null) continue;
    if (heading.getBoundingClientRect().top > middle) break;
    section = heading.textContent?.replace(/\s+/g, " ").trim() || null;
  }
  return section;
}

/** How long after scrolling stops the reading position is remembered. */
const REMEMBER_AFTER_SCROLL_MS = 500;

/** How long a returned-to reading position is kept in place while the document finishes drawing. */
const SETTLE_MS = 1500;

function MarkdownImage({
  src,
  alt,
  node: _node,
  ...rest
}: React.ImgHTMLAttributes<HTMLImageElement> & ExtraProps): React.ReactElement {
  const handlers = useContext(LinkContext);
  const source = src !== undefined && handlers ? handlers.resolveImage(src) : null;
  const url = source === null ? null : source.kind === "url" ? source.src : workspaceFileUrl(source.location);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const frameRef = useRef<HTMLSpanElement>(null);
  // Big enough for the expand button, and not inside a link (clicking it follows the link)
  const [expandable, setExpandable] = useState(false);
  // The full-window view's caption while it's open, else null
  const [viewerCaption, setViewerCaption] = useState<string | null>(null);

  const inLink = () => frameRef.current?.closest("a") != null;
  const openFullWindow = () => {
    if (frameRef.current === null || inLink()) return;
    setViewerCaption(fullWindowCaption(frameRef.current, alt ?? null, "Image"));
  };

  if (url === null || failedUrl === url) {
    const where = source?.kind === "workspace" ? source.location : src;
    return (
      <span className={styles.missingImage} role="img" aria-label={alt || "Image"} title={`Image not found: ${where ?? ""}`}>
        {alt || "Image"} (not found)
      </span>
    );
  }
  return (
    <span ref={frameRef} className={styles.image}>
      <img
        {...rest}
        src={url}
        alt={alt ?? ""}
        loading="lazy"
        onError={() => setFailedUrl(url)}
        onLoad={(e) => {
          const img = e.currentTarget;
          setExpandable(img.naturalWidth >= EXPANDABLE_MIN_SIZE && img.naturalHeight >= EXPANDABLE_MIN_SIZE && !inLink());
        }}
        onDoubleClick={openFullWindow}
      />
      {expandable && <ExpandButton label="Open image in full window" onClick={openFullWindow} />}
      {viewerCaption !== null && (
        <DiagramViewer
          content={{ kind: "image", src: url, alt: alt ?? "" }}
          caption={viewerCaption}
          background="var(--color-bg)"
          onClose={() => setViewerCaption(null)}
        />
      )}
    </span>
  );
}

// Build the components map once — stable reference, no re-creation on render.
// ---------------------------------------------------------------------------
// Code blocks
// ```mermaid blocks become diagrams; every other block renders as usual.
// ---------------------------------------------------------------------------

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: { className?: unknown };
  children?: HastNode[];
}

function hastText(node: HastNode): string {
  return node.value ?? (node.children ?? []).map(hastText).join("");
}

function MarkdownPre({ node, children, ...rest }: React.HTMLAttributes<HTMLPreElement> & ExtraProps): React.ReactElement {
  const code = (node as HastNode | undefined)?.children?.find((child) => child.type === "element");
  const classes = code?.tagName === "code" ? [code.properties?.className].flat() : [];
  if (code !== undefined && classes.includes("language-mermaid")) {
    return <MermaidDiagram code={hastText(code)} />;
  }
  return <CodeBlock {...rest}>{children}</CodeBlock>;
}

/** A code block with a copy button, shown on hover or keyboard focus. */
function CodeBlock({ children, ...rest }: React.HTMLAttributes<HTMLPreElement>): React.ReactElement {
  const preRef = useRef<HTMLPreElement>(null);
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), 1500);
    return () => clearTimeout(timer);
  }, [status]);

  const copy = () => {
    const text = preRef.current?.querySelector("code")?.textContent ?? preRef.current?.textContent ?? "";
    navigator.clipboard.writeText(text).then(
      () => setStatus("copied"),
      () => setStatus("failed"),
    );
  };

  const label = status === "copied" ? "Copied" : status === "failed" ? "Couldn't copy" : "Copy code";
  return (
    <div className={styles.codeBlock}>
      <pre ref={preRef} {...rest}>
        {children}
      </pre>
      <button
        type="button"
        className={`${styles.copyBtn} ${status !== "idle" ? styles.copyBtnShown : ""}`}
        onClick={copy}
        aria-label={label}
        title={label}
      >
        {status === "copied" ? (
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M3 8.5l3.5 3.5L13 4.5" />
          </svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinejoin="round" aria-hidden="true">
            <rect x="5.5" y="5.5" width="8" height="8" rx="1" />
            <path d="M10.5 3.5v-1a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h1" />
          </svg>
        )}
        <span className={styles.srOnlyLive} aria-live="polite">
          {status === "idle" ? "" : label}
        </span>
      </button>
    </div>
  );
}

const markdownComponents: Components = {
  a: MarkdownLink,
  pre: MarkdownPre,
  img: MarkdownImage,
  code: MarkdownCode,
};

// ---------------------------------------------------------------------------
// rehype-highlight options
// ---------------------------------------------------------------------------

const rehypeHighlightOptions: RehypeHighlightOptions = {
  languages: {
    json: langJson,
    python: langPython,
    javascript: langJavascript,
    typescript: langTypescript,
    go: langGo,
    c: langC,
    cpp: langCpp,
    xml: langXml,
    html: langXml,
  },
  detect: false,
};

// ---------------------------------------------------------------------------
// HTML sanitizing
// Documents may embed raw HTML (rehype-raw), and documents aren't trusted:
// a workspace can hold cloned repos or vendored packages. Everything is
// filtered through GitHub's allow-list (hast-util-sanitize defaultSchema),
// which drops <script>, <style>, <iframe>, <form>, <meta>, <base>, <object>,
// <embed>, <svg>, event handlers, style attributes and unsafe URL schemes.
//
// It also prefixes id/name values with "user-content-" so a document can't
// clobber page globals (e.g. id="markdownApi"); findAnchorTarget() looks
// for the prefixed id too. KaTeX and highlighting run after sanitizing so
// their generated markup (KaTeX's inline styles, hljs-* class names)
// survives; both only produce markup from the math / code text itself.
// KaTeX is loaded on demand (katexLoader.ts), so it's left out until then.
// ---------------------------------------------------------------------------

const CLOBBER_PREFIX = defaultSchema.clobberPrefix ?? "user-content-";

type RehypePluginList = NonNullable<MarkdownOptions["rehypePlugins"]>;

function buildRehypePlugins(katex: RehypeKatex | null, smartValues: boolean): RehypePluginList {
  return [
    rehypeRaw,
    [rehypeSanitize, defaultSchema],
    ...(katex === null ? [] : [katex]),
    [rehypeHighlight, rehypeHighlightOptions],
    // After sanitizing: it only marks inline code that holds a value (smart-values.md)
    ...(smartValues ? [rehypeSmartValues] : []),
    // Last, so heading ids come from the text as rendered
    rehypeHeadingIds,
  ];
}

// $…$ / $$…$$ / ```math math (KaTeX), with GitHub's rules for single dollars
// (Plus Obsidian's [[wiki links]], added per document; see remarkPlugins below.)
// Front matter (YAML / TOML at the top of a file) is parsed so it can be dropped.
type PluginList = NonNullable<MarkdownOptions["remarkPlugins"]>;
const baseRemarkPlugins: PluginList = [remarkGfm, [remarkFrontmatter, ["yaml", "toml"]], remarkMath, remarkMathDollars];

const NO_ATTACHMENTS: string[] = [];
// The narrowest view the notes column is shown in: the narrowest text (560 px),
// the column and the gap before it (340 px, --notes-column-room), and the
// article's side padding (2 × 32 px)
const NOTES_COLUMN_MIN_VIEW = 560 + 340 + 64;
// The pinned outline's width, and the drop-down's (Outline.module.css)
const OUTLINE_COLUMN_WIDTH = 220;
const OUTLINE_DROPDOWN_WIDTH = 320;

const NO_HIGHLIGHTS: readonly Highlight[] = [];
const NO_BOOKMARKS: readonly Bookmark[] = [];

const remarkRehypeOptions = {
  // Footnote ids are prefixed by the sanitizer instead, so they aren't doubled
  clobberPrefix: "",
  // Front matter is metadata, not content: render nothing for it
  handlers: { yaml: () => undefined, toml: () => undefined },
};

/**
 * The element an in-document anchor points at: by id, then by legacy
 * <a name="…">, each with and without the clobber prefix.
 */
function findAnchorTarget(anchorId: string): HTMLElement | null {
  for (const candidate of [anchorId, CLOBBER_PREFIX + anchorId]) {
    const target = document.getElementById(candidate) ?? document.getElementsByName(candidate)[0];
    if (target) return target;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function MarkdownViewer({
  toolbar,
  barRef,
  emptyState,
  content,
  contentId = null,
  loading: documentLoading,
  error,
  selectedId,
  anchor,
  navigationKey,
  restorePosition = null,
  rememberPositionRef,
  onLeave,
  onShowRound,
  onAnchorClick,
  documents = [],
  attachments = NO_ATTACHMENTS,
  currentLocation = null,
  onOpenDocument,
  documentNote,
  onEditDocumentNote,
  unitApproval,
  changes,
  searchQuery = "",
  searchFocus = null,
  outline,
  onOutlineDockedChange,
  marksMenu,
  onSectionChange,
  inlineNotes = false,
  notesBeside = false,
  requestCard = null,
  onNotesShownInline,
  highlights = NO_HIGHLIGHTS,
  bookmarks = NO_BOOKMARKS,
  markFocus = null,
  markHandlers,
  onLocatedChange,
  smartValues = true,
}: MarkdownViewerProps): React.ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null);

  // The notes column, when the view has room for it and the narrowest text
  // beside it; else notes are shown inline (notes-column.md §4)
  const [roomForColumn, setRoomForColumn] = useState(true);
  useEffect(() => {
    const el = scrollRef.current;
    if (!notesBeside || el === null) return;
    const observer = new ResizeObserver(() => setRoomForColumn(el.clientWidth >= NOTES_COLUMN_MIN_VIEW));
    observer.observe(el);
    return () => observer.disconnect();
  }, [notesBeside]);
  const notesColumn = notesBeside && roomForColumn;

  // A pinned outline docks beside the text unless the notes column needs its
  // room: shown beside without it, but not with it (outline-dropdown.md §2)
  const frameRef = useRef<HTMLDivElement>(null);
  // The view's width with the outline not docked: the frame's, less the
  // text's scrollbar. Measured before the outline can dock, so pinning it
  // doesn't dock it for a frame where the notes column has the room
  const [viewWithoutOutline, setViewWithoutOutline] = useState<number | null>(null);
  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) return;
    const observer = new ResizeObserver(() => {
      const scroller = scrollRef.current;
      setViewWithoutOutline(frame.clientWidth - (scroller === null ? 0 : scroller.offsetWidth - scroller.clientWidth));
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);
  const outlineDocked =
    outline?.pinned === true &&
    viewWithoutOutline !== null &&
    !(notesBeside && viewWithoutOutline >= NOTES_COLUMN_MIN_VIEW && viewWithoutOutline - OUTLINE_COLUMN_WIDTH < NOTES_COLUMN_MIN_VIEW);
  useEffect(() => {
    onOutlineDockedChange?.(outlineDocked);
  }, [onOutlineDockedChange, outlineDocked]);
  const notesInline = inlineNotes || (notesBeside && !roomForColumn);
  useEffect(() => {
    onNotesShownInline?.(notesBeside && !roomForColumn);
  }, [onNotesShownInline, notesBeside, roomForColumn]);
  const articleRef = useRef<HTMLElement>(null);

  // Showing notes another way (the menu, or a resize that brings the column
  // or takes it away) makes the document longer or shorter, and so does
  // resizing the window: the text at the middle of the view is kept there.
  // It's noted as the reader scrolls, as the layout has already changed by
  // the time React or the resize tells of it
  const notesShown = notesColumn ? "column" : notesInline ? "inline" : "icons";
  const shownAnchor = useRef<ViewAnchor | null>(null);
  const keepingAnchor = useRef(false);
  const restoreShownAnchor = useCallback(() => {
    const container = scrollRef.current;
    const article = articleRef.current;
    const anchor = shownAnchor.current;
    if (container !== null && article !== null && anchor !== null) restoreViewAnchor(container, article, anchor);
  }, []);
  useEffect(() => {
    const container = scrollRef.current;
    if (container === null) return;
    let size = `${container.clientWidth}x${container.clientHeight}`;
    let frame = 0;
    // Once a frame: a new size brings the anchor back (the scrolling that
    // came with it is the text reflowing, not the reader); else the reader
    // scrolled, and the anchor follows
    const onChange = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const article = articleRef.current;
        const sized = `${container.clientWidth}x${container.clientHeight}`;
        if (sized !== size) {
          size = sized;
          restoreShownAnchor();
        } else if (!keepingAnchor.current && article !== null) {
          shownAnchor.current = viewAnchor(container, article);
        }
      });
    };
    const observer = new ResizeObserver(onChange);
    observer.observe(container);
    container.addEventListener("scroll", onChange, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      container.removeEventListener("scroll", onChange);
    };
  }, [restoreShownAnchor]);
  const notesShownBefore = useRef(notesShown);
  // Once for the column coming or going, before it's painted, and again once
  // inline notes are placed (MarksLayer's effects run before these); scrolling
  // meanwhile doesn't move the anchor
  useLayoutEffect(() => {
    if (notesShownBefore.current === notesShown) return;
    notesShownBefore.current = notesShown;
    keepingAnchor.current = true;
    restoreShownAnchor();
  }, [notesShown, restoreShownAnchor]);
  useEffect(() => {
    if (!keepingAnchor.current) return;
    restoreShownAnchor();
    keepingAnchor.current = false;
  }, [notesShown, restoreShownAnchor]);

  // The shown document's listing, for its metadata header
  const currentDoc = documents.find((doc) => doc.id === (contentId ?? selectedId));

  // -------------------------------------------------------------------------
  // KaTeX, loaded the first time a document may contain math
  // -------------------------------------------------------------------------
  // Until it arrives the document counts as still loading, so scrolling to
  // anchors, restoring scroll and find all run on the finished layout.
  // If it can't load, the document is shown with its math as plain text.
  const [katex, setKatex] = useState<RehypeKatex | "failed" | null>(loadedRehypeKatex);
  const needsKatex = content !== null && katex === null && mayContainMath(content);
  useEffect(() => {
    if (!needsKatex) return;
    let cancelled = false;
    loadRehypeKatex().then(
      // A function passed to a state setter is called as an updater: wrap it
      (plugin) => {
        if (!cancelled) setKatex(() => plugin);
      },
      (loadError: unknown) => {
        console.error("Couldn't load KaTeX", loadError);
        if (!cancelled) setKatex("failed");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [needsKatex]);
  const loading = documentLoading || needsKatex;
  const rehypePlugins = useMemo(
    () => buildRehypePlugins(katex === null || katex === "failed" ? null : katex, smartValues),
    [katex, smartValues],
  );

  // -------------------------------------------------------------------------
  // Reading position (docs/design/reading-position.md)
  //
  // Where the reader is gets remembered as they leave a history entry: the
  // app calls `remember` before it navigates, and Back/Forward are caught
  // here before the router sees them. A position to return to takes
  // precedence over Effects 1 and 2 (anchor / top): they skip while it is
  // pending, and Effect 3 applies it once this entry's document is rendered.
  //
  // Must stay declared before Effects 1 and 2 so they see the pending value.
  // -------------------------------------------------------------------------
  const pendingRestoreRef = useRef<ReadingPosition | null>(null);

  // What's shown, as of the last render, for `remember`
  const shownRef = useRef({ navigationKey, selectedId, contentId, ready: false, onLeave });
  useLayoutEffect(() => {
    shownRef.current = { navigationKey, selectedId, contentId, ready: !loading && content !== null, onLeave };
  });
  const remember = useCallback(() => {
    const { navigationKey, selectedId, contentId, ready, onLeave } = shownRef.current;
    const container = scrollRef.current;
    const article = articleRef.current;
    // Not while the entry's document is still loading: the one shown isn't it
    if (navigationKey === undefined || selectedId === null || contentId !== selectedId || !ready) return;
    if (container === null || article === null) return;
    const position = readingPositionOf(container, article);
    if (position === null) return;
    rememberReadingPosition(navigationKey, position);
    onLeave?.(selectedId, position, position.atTop ? null : sectionAt(container, article));
  }, []);
  useEffect(() => {
    if (rememberPositionRef === undefined) return;
    rememberPositionRef.current = remember;
    return () => {
      rememberPositionRef.current = null;
    };
  }, [rememberPositionRef, remember]);
  // Back/Forward, while the document left is still shown
  useEffect(() => {
    onHistoryLeave(remember);
    return () => onHistoryLeave(null);
  }, [remember]);
  // And once the reader stops scrolling, for the Recent menu: closing the
  // window or the app leaves no time to (the main process drops what a
  // closing page sends)
  useEffect(() => {
    const container = scrollRef.current;
    if (container === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(remember, REMEMBER_AFTER_SCROLL_MS);
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      container.removeEventListener("scroll", onScroll);
    };
  }, [remember]);

  useEffect(() => {
    pendingRestoreRef.current = restorePosition;
    // Only a new history entry brings a new position to restore.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigationKey]);

  // -------------------------------------------------------------------------
  // Effect 1 — document switch
  //
  // When selectedId changes the user navigated to a different document.
  //   • If the new URL already carries an anchor (e.g. user pressed Forward
  //     into a deep-linked URL), wait until content is rendered then scroll to
  //     that element.
  //   • If there is no anchor, simply reset the scroll container to the top.
  //
  // Dependency: [selectedId] — intentionally excludes `anchor` so that
  // clicking TOC links within the same document does NOT re-trigger this
  // effect and jump back to top.
  // -------------------------------------------------------------------------
  const prevSelectedIdRef = useRef<string | null>(null);

  useEffect(() => {
    // Ignore the very first render pass where selectedId hasn't changed yet.
    if (prevSelectedIdRef.current === selectedId) return;
    prevSelectedIdRef.current = selectedId;
    if (pendingRestoreRef.current !== null) return;

    if (!anchor) {
      // No anchor → scroll container back to top immediately.
      if (scrollRef.current) {
        scrollRef.current.scrollTop = 0;
      }
      return;
    }

    // Anchor present → content may not be in the DOM yet (still loading).
    // Poll briefly until the element appears, then scroll to it.
    let attempts = 0;
    const MAX_ATTEMPTS = 20; // 20 × 50 ms = 1 s max wait
    const intervalId = setInterval(() => {
      const target = findAnchorTarget(anchor);
      if (target) {
        clearInterval(intervalId);
        target.scrollIntoView({ behavior: "instant", block: "start" });
      } else if (++attempts >= MAX_ATTEMPTS) {
        clearInterval(intervalId);
      }
    }, 50);

    return () => clearInterval(intervalId);
    // anchor is intentionally excluded — this effect tracks document changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // -------------------------------------------------------------------------
  // Effect 2 — anchor change within the same document
  //
  // Fires whenever `anchor` changes while the same document is displayed
  // (i.e. the user clicked a TOC link, or pressed Back from an anchored URL
  // to the bare document URL).
  //
  // • anchor is truthy  → content is already rendered; scroll to the element.
  // • anchor is falsy   → the hash was removed (e.g. Back from /doc/x#section
  //                        to /doc/x).  Reset the scroll container to the top
  //                        so the viewport is not left stranded mid-document.
  //
  // Guard: skip when content isn't ready (loading or null) to avoid no-ops.
  //
  // A live reload changes `content` but neither the document nor the anchor:
  // keep the reader's scroll position instead of jumping to the anchor or top.
  // -------------------------------------------------------------------------
  const scrolledForRef = useRef<{ contentId: string | null; anchor: string | null } | null>(null);

  useEffect(() => {
    if (loading || content === null) return;
    const scrolledFor = scrolledForRef.current;
    const currentAnchor = anchor ?? null;
    if (scrolledFor !== null && scrolledFor.contentId === contentId && scrolledFor.anchor === currentAnchor) return;
    scrolledForRef.current = { contentId, anchor: currentAnchor };
    if (pendingRestoreRef.current !== null) return;

    if (!anchor) {
      // No anchor in the current route — scroll the viewer back to the top.
      if (scrollRef.current) {
        scrollRef.current.scrollTop = 0;
      }
      return;
    }

    const target = findAnchorTarget(anchor);
    if (target) {
      target.scrollIntoView({ behavior: "auto", block: "start" });
    }
  }, [anchor, loading, content, contentId]);

  // -------------------------------------------------------------------------
  // Effect 3 — apply a pending reading position
  //
  // Waits for this entry's document: right after a document switch the old
  // content is still shown (not yet loading), hence the contentId check.
  // Diagrams and images drawn after the text push it down: it's kept in
  // place for a moment, until the reader scrolls themselves.
  // -------------------------------------------------------------------------
  const settlingRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const position = pendingRestoreRef.current;
    const container = scrollRef.current;
    const article = articleRef.current;
    if (position === null || loading || content === null || contentId !== selectedId) return;
    if (container === null || article === null) return;
    pendingRestoreRef.current = null;
    settlingRef.current?.();
    const anchor = restoreReadingPosition(container, article, position);
    if (anchor === null || anchor.atTop) return;
    const observer = new ResizeObserver(() => restoreViewAnchor(container, article, anchor));
    observer.observe(article);
    const stop = () => {
      settlingRef.current = null;
      observer.disconnect();
      clearTimeout(timer);
      container.removeEventListener("wheel", stop);
      container.removeEventListener("pointerdown", stop);
      container.removeEventListener("touchstart", stop);
      window.removeEventListener("keydown", stop);
    };
    const timer = setTimeout(stop, SETTLE_MS);
    container.addEventListener("wheel", stop, { passive: true });
    container.addEventListener("pointerdown", stop, { passive: true });
    container.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("keydown", stop);
    settlingRef.current = stop;
  }, [navigationKey, loading, content, contentId, selectedId]);
  // Another entry, or the viewer gone: no longer kept there
  useEffect(() => () => settlingRef.current?.(), [navigationKey]);

  // -------------------------------------------------------------------------
  // Effect 4 — search highlights
  //
  // Highlights every match of the sidebar's search in the shown document,
  // re-done on each render of new content (live reload included). A search
  // result that was opened (searchFocus) is scrolled to once, and marked as
  // the current match; declared after Effects 1–3 so it wins over their
  // scroll-to-top on the same render. Hidden while the find bar is in use.
  // -------------------------------------------------------------------------
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const findActive = findOpen && findQuery !== "";

  const focusedNonceRef = useRef<number | null>(null);
  const currentMatchRef = useRef<number | null>(null);

  // Another document (or none) is shown: its current match no longer applies.
  // Must run before the effect below, which may set a new one.
  useEffect(() => {
    currentMatchRef.current = null;
  }, [contentId]);

  useEffect(() => {
    const article = articleRef.current;
    if (loading || content === null || article === null || searchQuery === "") {
      clearMatches("search");
      currentMatchRef.current = null;
      return;
    }
    if (findActive) {
      clearMatches("search");
      return;
    }
    const ranges = findMatches(article, searchQuery);

    const wantsFocus =
      searchFocus !== null && searchFocus.docId === contentId && searchFocus.nonce !== focusedNonceRef.current;
    if (wantsFocus) {
      focusedNonceRef.current = searchFocus.nonce;
      // Counted in the markdown source, where e.g. link URLs also match; the
      // rendered text can have fewer, so fall back to the last one
      currentMatchRef.current = ranges.length === 0 ? null : Math.min(searchFocus.occurrence, ranges.length - 1);
    } else if (currentMatchRef.current !== null && currentMatchRef.current >= ranges.length) {
      currentMatchRef.current = null;
    }

    const current = currentMatchRef.current === null ? null : (ranges[currentMatchRef.current] ?? null);
    showMatches("search", ranges, current);

    const scroller = scrollRef.current;
    if (wantsFocus && current !== null && scroller !== null) {
      // Bring the match to the upper third of the viewer
      const offset = current.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      scroller.scrollTop += offset - scroller.clientHeight / 3;
    }
  }, [content, contentId, loading, searchQuery, searchFocus, findActive]);

  // -------------------------------------------------------------------------
  // Effect 5 — find in document (⌘F / Ctrl+F)
  //
  // Typing jumps to the first match from the top of the view. A live reload
  // keeps the current match (by index); another document starts with none
  // selected until Next / Previous.
  // -------------------------------------------------------------------------
  const findInputRef = useRef<HTMLInputElement>(null);
  const findRangesRef = useRef<Range[]>([]);
  const findIndexRef = useRef(-1);
  const findQueryRef = useRef<string | null>(null);
  const findDocRef = useRef<string | null>(null);
  const [findIndex, setFindIndex] = useState(-1);
  const [findTotal, setFindTotal] = useState(0);

  /** Scroll `range` into the upper third of the viewer, unless it's already comfortably visible. */
  const revealRange = useCallback((range: Range) => {
    const scroller = scrollRef.current;
    if (scroller === null) return;
    const viewTop = scroller.getBoundingClientRect().top;
    const offset = range.getBoundingClientRect().top - viewTop;
    // The find bar covers the top of the view
    if (offset < 48 || offset > scroller.clientHeight - 48) scroller.scrollTop += offset - scroller.clientHeight / 3;
  }, []);

  /** Make match `index` (or none, -1) the current one. */
  const selectFindMatch = useCallback(
    (index: number, reveal: boolean) => {
      const ranges = findRangesRef.current;
      findIndexRef.current = index;
      setFindIndex(index);
      const current = ranges[index] ?? null;
      showMatches("find", ranges, current);
      if (reveal && current !== null) revealRange(current);
    },
    [revealRange],
  );

  /** The first match at or below the top of the view (wrapping to the first overall). */
  const firstVisibleMatch = useCallback((): number => {
    const scroller = scrollRef.current;
    const ranges = findRangesRef.current;
    if (scroller === null || ranges.length === 0) return -1;
    const viewTop = scroller.getBoundingClientRect().top;
    const index = ranges.findIndex((r) => r.getBoundingClientRect().top >= viewTop);
    return index === -1 ? 0 : index;
  }, []);

  useEffect(() => {
    const article = articleRef.current;
    if (!findOpen || findQuery === "" || loading || content === null || article === null) {
      findRangesRef.current = [];
      findQueryRef.current = findOpen ? findQuery : null;
      clearMatches("find");
      setFindTotal(0);
      findIndexRef.current = -1;
      setFindIndex(-1);
      return;
    }
    const ranges = findMatches(article, findQuery);
    findRangesRef.current = ranges;
    setFindTotal(ranges.length);

    const queryChanged = findQueryRef.current !== findQuery;
    const docChanged = findDocRef.current !== contentId;
    findQueryRef.current = findQuery;
    findDocRef.current = contentId;

    if (queryChanged) selectFindMatch(firstVisibleMatch(), true);
    else if (docChanged) selectFindMatch(-1, false);
    else selectFindMatch(Math.min(findIndexRef.current, ranges.length - 1), false);
  }, [findOpen, findQuery, content, contentId, loading, selectFindMatch, firstVisibleMatch]);

  const findNext = useCallback(() => {
    const total = findRangesRef.current.length;
    if (total === 0) return;
    const index = findIndexRef.current;
    selectFindMatch(index < 0 ? firstVisibleMatch() : (index + 1) % total, true);
  }, [selectFindMatch, firstVisibleMatch]);

  const findPrevious = useCallback(() => {
    const total = findRangesRef.current.length;
    if (total === 0) return;
    const index = findIndexRef.current;
    const from = index < 0 ? firstVisibleMatch() : index;
    selectFindMatch((from - 1 + total) % total, true);
  }, [selectFindMatch, firstVisibleMatch]);

  const closeFind = useCallback(() => {
    setFindOpen(false);
    scrollRef.current?.focus({ preventScroll: true });
  }, []);

  // ⌘F / Ctrl+F opens the find bar (or re-selects its text); ⌘G / F3 step
  // through matches, with Shift going back. The desktop Edit menu shows
  // these and sends the same commands when its items are clicked.
  useEffect(() => {
    const openFind = () => {
      setFindOpen(true);
      findInputRef.current?.focus();
      findInputRef.current?.select();
    };
    function onKeyDown(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && !e.shiftKey && !e.altKey && key === "f") {
        e.preventDefault();
        openFind();
      } else if (findOpen && ((mod && !e.altKey && key === "g") || e.key === "F3")) {
        e.preventDefault();
        if (e.shiftKey) findPrevious();
        else findNext();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    const unsubscribe = desktopApi?.onFindCommand((command) => {
      if (command === "open") openFind();
      // Next / Previous with no find bar open start a search, as in browsers
      else if (command === "next" || command === "previous") {
        if (!findOpen) openFind();
        else if (command === "next") findNext();
        else findPrevious();
      }
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unsubscribe?.();
    };
  }, [findOpen, findNext, findPrevious]);

  // Focus the input when the bar appears
  useEffect(() => {
    if (findOpen) {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    }
  }, [findOpen]);

  useEffect(
    () => () => {
      clearMatches("search");
      clearMatches("find");
    },
    [],
  );

  // -------------------------------------------------------------------------
  // Effect 6 — outline
  //
  // Headings are read from the rendered document, so ids, duplicates and
  // inline formatting match what's on screen. The active heading is the last
  // one at or above a line near the top of the view (or the last heading
  // once scrolled to the bottom, where short final sections can't reach it).
  // -------------------------------------------------------------------------
  const [outlineHeadings, setOutlineHeadings] = useState<OutlineHeading[]>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const headingElementsRef = useRef<HTMLElement[]>([]);

  useEffect(() => {
    const article = articleRef.current;
    const elements =
      loading || content === null || article === null
        ? []
        : [...article.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")].filter((el) => el.id !== "");
    headingElementsRef.current = elements;
    const next = elements.map((el) => ({
      id: el.id,
      text: el.textContent?.trim() ?? "",
      level: Number(el.tagName.slice(1)),
    }));
    // Keep the same array when nothing changed (live reload of body text)
    setOutlineHeadings((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [content, contentId, loading]);

  // The section being read, for the outline and the path, which always shows it
  const [reachedHeadingId, setReachedHeadingId] = useState<string | null>(null);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller === null) return;
    let frame = 0;

    function update() {
      frame = 0;
      if (scroller === null) return;
      const elements = headingElementsRef.current;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      // A heading counts as reached once it's within the top 80px of the view
      const line = scroller.getBoundingClientRect().top + 80;
      let active: HTMLElement | undefined = atBottom ? elements[elements.length - 1] : undefined;
      if (active === undefined) {
        for (const el of elements) {
          if (el.getBoundingClientRect().top <= line) active = el;
          else break;
        }
      }
      setReachedHeadingId(active?.id ?? null);
      setActiveHeadingId(active?.id ?? elements[0]?.id ?? null);
    }
    function onScroll() {
      if (frame === 0) frame = requestAnimationFrame(update);
    }

    update();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    // The document's height also changes without scrolling: images loading,
    // Mermaid diagrams replacing their placeholders, the window resizing
    const resizes = new ResizeObserver(onScroll);
    if (articleRef.current !== null) resizes.observe(articleRef.current);
    resizes.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      resizes.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [outlineHeadings]);
  const reachedText = outlineHeadings.find((h) => h.id === reachedHeadingId)?.text ?? null;
  useEffect(() => {
    onSectionChange?.(reachedHeadingId === null || reachedText === null ? null : { id: reachedHeadingId, text: reachedText });
  }, [onSectionChange, reachedHeadingId, reachedText]);

  // -------------------------------------------------------------------------
  // Link handlers shared with MarkdownLink via context
  // -------------------------------------------------------------------------
  // Obsidian [[links]] resolve against this workspace and document
  const remarkPlugins = useMemo(
    (): PluginList => [
      ...baseRemarkPlugins,
      [remarkObsidian, { documents: documents.map((doc) => doc.location), attachments, currentLocation }],
    ],
    [documents, attachments, currentLocation],
  );

  // The whole front matter, for the header (the rendered text leaves it out)
  const frontMatter = useMemo(() => (content === null ? null : frontMatterProperties(content)), [content]);

  const idsByLocation = useMemo(
    () => new Map(documents.map((doc) => [doc.location, doc.id])),
    [documents],
  );

  // findAnchorTarget uses document.getElementById rather than
  // querySelector("#…"): CSS id selectors reject ids that start with a digit
  // unless escaped, so getElementById is safe for slugs like "3-core-concepts".
  const scrollToAnchor = useCallback((anchorId: string) => {
    findAnchorTarget(anchorId)?.scrollIntoView({ behavior: "auto", block: "start" });
  }, []);

  const linkHandlers = useMemo<LinkHandlers>(
    () => ({
      resolve: (href) => resolveLink(href, currentLocation, idsByLocation),
      resolveImage: (src) => resolveImageSrc(src, currentLocation),
      onAnchor: (anchorId) => {
        // Where the reader was, for Back, before scrolling away from it
        remember();
        // Scroll now — re-clicking the anchor already in the URL changes
        // nothing that Effect 2 would react to — then record it in history.
        scrollToAnchor(anchorId);
        onAnchorClick?.(anchorId);
      },
      onOpenDocument: (id, anchorId) => onOpenDocument?.(id, anchorId),
    }),
    [currentLocation, idsByLocation, remember, scrollToAnchor, onAnchorClick, onOpenDocument],
  );

  // ── Highlights found in the text (MarksLayer), for the outline and the
  // Marks view ───────────────────────────────────────────────────────────────
  const ready = !loading && error === null && content !== null;
  // Which outline entries are bookmarked (identified as MarksLayer does)
  const outlineBookmarked = useMemo(
    () =>
      headingIdentities(outlineHeadings.map((h) => ({ level: h.level, text: h.text.replace(/\s+/g, " ") }))).map(
        (heading) => findBookmark(bookmarks, heading) !== undefined,
      ),
    [outlineHeadings, bookmarks],
  );

  // Each placed highlight's outline entry (the last heading before it), from
  // the document as just painted, and the entries' count
  const [outlineSections, setOutlineSections] = useState<{ entries: number; byId: ReadonlyMap<string, number> }>(() => ({
    entries: 0,
    byId: new Map(),
  }));
  // Highlights per outline entry, resolved notes left out as in the Documents list
  const outlineCounts = useMemo(() => {
    const counts = Array.from({ length: outlineSections.entries }, () => 0);
    for (const h of highlights) {
      const section = outlineSections.byId.get(h.id);
      if (section !== undefined && isCounted(h)) counts[section] = (counts[section] ?? 0) + 1;
    }
    return counts;
  }, [outlineSections, highlights]);
  // Each outline entry's tasks, from the scan (identified as bookmarks are):
  // it comes with each rescan, so the counts follow an agent ticking tasks
  const outlineTasks = useMemo(() => {
    const scanned = headingIdentities(currentDoc?.headings ?? []);
    const tasks = currentDoc?.headings.map((h) => h.tasks) ?? [];
    return headingIdentities(outlineHeadings.map((h) => ({ level: h.level, text: h.text.replace(/\s+/g, " ") }))).map((heading) => {
      const i = scanned.findIndex((h) => sameHeading(h, heading));
      return i < 0 ? undefined : tasks[i];
    });
  }, [outlineHeadings, currentDoc?.headings]);
  // The task count in the header lists the tasks as rendered, and goes to the one chosen
  const listTasks = useCallback(() => (articleRef.current === null ? [] : readTasks(articleRef.current)), []);
  const openTask = useCallback(
    (index: number) => {
      const box = articleRef.current === null ? undefined : taskBoxes(articleRef.current)[index];
      if (box === undefined) return;
      (box.closest("li") ?? box).scrollIntoView({ behavior: "auto", block: "center" });
    },
    [],
  );
  // Above the text: the marks layer lists the highlights it couldn't find in it there,
  // and in the header's details under the document bar while they're open
  const [unplacedSlot, setUnplacedSlot] = useState<HTMLDivElement | null>(null);
  const [pinnedSlot, setPinnedSlot] = useState<HTMLDivElement | null>(null);
  // The left of the document bar: the header's summary, once it's scrolled past
  const [summarySlot, setSummarySlot] = useState<HTMLDivElement | null>(null);
  // The highlights placed as just painted (in the text, or on a heading), to count the notes that weren't
  const [locatedIds, setLocatedIds] = useState<ReadonlySet<string>>(() => new Set());
  const notFound = useMemo(
    () => highlights.filter((h) => !locatedIds.has(h.id) && unplacedFirst(h)).length,
    [highlights, locatedIds],
  );
  const handlePainted = useCallback(
    (located: ReadonlyMap<string, Range>, atSection: ReadonlyMap<string, HTMLElement>) => {
      const article = articleRef.current;
      // The same headings as the outline lists
      const elements = article === null ? [] : [...article.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")].filter((el) => el.id !== "");
      const byId = new Map<string, number>();
      for (const [id, range] of located) {
        let section = -1;
        elements.forEach((el, i) => {
          if (el.contains(range.startContainer) || el.compareDocumentPosition(range.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING) {
            section = i;
          }
        });
        if (section >= 0) byId.set(id, section);
      }
      // Notes kept on a heading count under it
      for (const [id, heading] of atSection) {
        const section = elements.indexOf(heading);
        if (section >= 0) byId.set(id, section);
      }
      setOutlineSections({ entries: elements.length, byId });
      setLocatedIds(new Set([...located.keys(), ...atSection.keys()]));
      if (ready && contentId !== null) {
        const headings = new Map([...atSection].map(([id, el]) => [id, (el.textContent ?? "").replace(/\s+/g, " ").trim()]));
        onLocatedChange?.({ docId: contentId, ids: new Set(located.keys()), atSection: headings });
      }
    },
    [ready, contentId, onLocatedChange],
  );

  // The drop-down hangs under its button (or ⋯, where it has folded), from
  // the bar's bottom edge; right-aligned with the bar where it would run past
  const ownBarRef = useRef<HTMLDivElement>(null);
  const documentBarRef = barRef ?? ownBarRef;
  const dropdownOpen = outline !== undefined && outline.open && !outlineDocked;
  const marksOpen = marksMenu?.open === true;
  // The marks' drop-down hangs as the outline's does, under its own button
  const dropdownAnchorRef = dropdownOpen ? outline?.anchorRef : marksOpen ? marksMenu?.anchorRef : undefined;
  const [dropdownLeft, setDropdownLeft] = useState(0);
  useLayoutEffect(() => {
    const bar = documentBarRef.current;
    if (dropdownAnchorRef === undefined || bar === null) return;
    function place() {
      const anchor = dropdownAnchorRef?.current;
      if (bar === null || anchor === null || anchor === undefined) return;
      const left = anchor.getBoundingClientRect().left - bar.getBoundingClientRect().left;
      setDropdownLeft(Math.max(8, Math.min(left, bar.clientWidth - OUTLINE_DROPDOWN_WIDTH - 8)));
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [dropdownAnchorRef, documentBarRef]);

  const showOutline = !loading && error === null && content !== null;
  const outlineProps = {
    headings: outlineHeadings,
    activeId: activeHeadingId,
    highlightCounts: outlineCounts,
    bookmarked: outlineBookmarked,
    taskCounts: outlineTasks,
  };

  // The document's marks under their sections: those placed before the
  // first heading at the top, those not found at the end
  const marksList = useMemo(() => {
    if (!marksOpen) return null;
    const sections = new Map([...locatedIds].map((id) => [id, outlineSections.byId.get(id) ?? -1]));
    return documentMarks({ highlights, note: documentNote, bookmarked: outlineBookmarked, sections });
  }, [marksOpen, locatedIds, outlineSections, highlights, documentNote, outlineBookmarked]);

  return (
    <div ref={frameRef} className={styles.viewerFrame}>
      <div className={`${styles.documentColumn} ${notesColumn ? styles.withNotesColumn : ""}`}>
        {/* The document's buttons, and on their left the header's summary
            (DocumentHeader), which takes the room they leave */}
        <div ref={documentBarRef} className={styles.documentBar}>
          <div ref={setSummarySlot} className={styles.barSummary} data-bar-room="" />
          {toolbar}
          {dropdownOpen && outline !== undefined && showOutline && (
            <Outline
              {...outlineProps}
              onSelect={(id) => {
                outline.onClose();
                linkHandlers.onAnchor(id);
              }}
              dropdown={{
                onClose: outline.onClose,
                anchorRef: outline.anchorRef,
                pinned: outline.pinned,
                onPinnedChange: outline.onPinnedChange,
                style: { left: dropdownLeft },
              }}
            />
          )}
          {marksMenu !== undefined && marksList !== null && showOutline && (
            <MarksDropdown
              groups={marksList}
              headings={outlineHeadings}
              status={currentDoc?.meta?.status}
              onOpenHighlight={marksMenu.onOpenHighlight}
              onOpenNote={marksMenu.onOpenNote}
              onOpenHeading={linkHandlers.onAnchor}
              onClose={marksMenu.onClose}
              anchorRef={marksMenu.anchorRef}
              style={{ left: dropdownLeft }}
            />
          )}
        </div>
        <div className={styles.documentBody}>
          {findOpen && (
            <FindBar
              query={findQuery}
              onQueryChange={setFindQuery}
              current={findIndex}
              total={findTotal}
              onNext={findNext}
              onPrevious={findPrevious}
              onClose={closeFind}
              inputRef={findInputRef}
            />
          )}
          <div
            className={styles.viewerRoot}
            ref={scrollRef}
            tabIndex={-1}
          >
            {/* ── Loading ── */}
            {loading && (
              <div className={styles.centeredState} aria-live="polite" aria-busy="true">
                <span className={styles.spinnerLarge} aria-hidden="true" />
                <span className={styles.stateLabel}>Loading document…</span>
              </div>
            )}

            {/* ── Error ── */}
            {!loading && error !== null && (
              <div className={styles.centeredState} role="alert">
                <span className={styles.errorIcon} aria-hidden="true">⚠</span>
                <span className={styles.stateLabel}>{error}</span>
              </div>
            )}

            {/* ── Empty / no selection ── */}
            {!loading && error === null && content === null && emptyState}
            {!loading && error === null && content === null && emptyState === undefined && (
              <div className={styles.centeredState}>
                <svg
                  className={styles.emptyIcon}
                  width="48"
                  height="48"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points="14,2 14,8 20,8"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <line x1="8" y1="13" x2="16" y2="13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  <line x1="8" y1="17" x2="12" y2="17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <span className={styles.stateLabel}>Select a document to preview</span>
              </div>
            )}

            {/* ── Rendered markdown ── */}
            {!loading && error === null && content !== null && (
              <>
              <DocumentHeader
                containerRef={scrollRef}
                doc={currentDoc}
                documents={documents}
                onOpenDocument={onOpenDocument}
                note={documentNote}
                onEditNote={onEditDocumentNote}
                unitApproval={unitApproval}
                frontMatter={frontMatter}
                changes={changes}
                notFound={markHandlers === undefined ? 0 : notFound}
                onUnplacedSlot={setUnplacedSlot}
                onPinnedSlot={setPinnedSlot}
                summarySlot={summarySlot}
                listTasks={listTasks}
                onOpenTask={openTask}
                onShowRound={onShowRound}
              />
              <article className={`${styles.article} folio-document`} aria-label="Rendered markdown" ref={articleRef}>
                <LinkContext.Provider value={linkHandlers}>
                  <ReactMarkdown
                    remarkPlugins={remarkPlugins}
                    remarkRehypeOptions={remarkRehypeOptions}
                    rehypePlugins={rehypePlugins}
                    components={markdownComponents}
                  >
                    {content}
                  </ReactMarkdown>
                </LinkContext.Provider>
              </article>
              </>
            )}
            {markHandlers !== undefined && (
              <MarksLayer
                articleRef={articleRef}
                containerRef={scrollRef}
                ready={ready}
                docKey={contentId}
                renderKey={content}
                inlineNotes={notesInline}
                notesColumn={notesColumn}
                requestCard={requestCard}
                highlights={highlights}
                bookmarks={bookmarks}
                focus={markFocus !== null && markFocus.docId === contentId ? markFocus : null}
                onAdd={markHandlers.add}
                onRecolor={markHandlers.recolor}
                onSetNote={markHandlers.setNote}
                onRemove={markHandlers.remove}
                onSetLoop={markHandlers.setLoop}
                rounds={markHandlers.rounds}
                sendTo={markHandlers.sendTo ?? null}
                recipients={markHandlers.recipients ?? null}
                elsewhere={markHandlers.elsewhere ?? null}
                onSaveAndSend={markHandlers.saveAndSend}
                onReplyAndSend={markHandlers.replyAndSend}
                onReply={markHandlers.reply}
                onEditReply={markHandlers.editReply}
                onDeleteReply={markHandlers.deleteReply}
                onSeen={markHandlers.markSeen}
                onToggleBookmark={markHandlers.toggleHeadingBookmark}
                onPainted={handlePainted}
                onSetSection={markHandlers.setSection}
                onTakePassage={markHandlers.takePassage}
                unplacedSlot={unplacedSlot}
                pinnedSlot={pinnedSlot}
              />
            )}
          </div>
        </div>
      </div>
      {outlineDocked && showOutline && <Outline {...outlineProps} onSelect={linkHandlers.onAnchor} />}
    </div>
  );
}
