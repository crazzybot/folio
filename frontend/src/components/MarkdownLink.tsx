/**
 * MarkdownLink.tsx — A link in rendered Markdown: in the document, and in
 * messages (MessageText.tsx), which allow only links to documents.
 *
 * Every <a> (markdown or raw HTML) is classified when rendered (links.ts):
 * anchors scroll within the document, workspace links open that document,
 * external links get an icon and open in the browser, source files of the
 * workspace open in the editor, unresolvable ones are marked.
 */

import React, { createContext, useContext } from "react";
import type { ExtraProps } from "react-markdown";
import { useHref } from "react-router-dom";
import { workspaceFileUrl } from "../api";
import type { ImageSource, LinkTarget } from "../links";
import type { InlinePath } from "../messageLinks";
import type { LineRange } from "../sourceLines";
import { Copied, InLinkContext, useWorkspaceFile } from "./CodeReference";
import styles from "./MarkdownViewer.module.css";

export interface LinkHandlers {
  resolve: (href: string) => LinkTarget | null;
  resolveImage: (src: string) => ImageSource | null;
  onAnchor: (anchor: string) => void;
  onOpenDocument: (id: string, anchor: string | null, lines?: LineRange) => void;
  /** What a path in inline code names; null when it isn't one. */
  inlinePath?: (text: string) => InlinePath | null;
  /** The kinds of link that work; others show as text with the address in their tooltip. All, left out. */
  kinds?: ReadonlySet<LinkTarget["kind"]>;
}

export const LinkContext = createContext<LinkHandlers | null>(null);

/** Let the browser handle modified clicks (new tab / window / download). */
function isPlainClick(e: React.MouseEvent): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

/** A link to a document of the workspace: a click opens it in this window. */
export function DocumentLink({
  target,
  onOpen,
  children,
  ...rest
}: Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "target"> & {
  target: Extract<LinkTarget, { kind: "document" }>;
  onOpen: LinkHandlers["onOpenDocument"];
}): React.ReactElement {
  // A document's app URL, as the router writes it ("#/doc/…" in the live demo)
  const documentHref = useHref(`/doc/${encodeURIComponent(target.id)}${target.anchor ? `#${target.anchor}` : ""}`);
  return (
    <a
      {...rest}
      // A real app URL, so modified clicks and "copy link" still work
      href={documentHref}
      onClick={(e) => {
        if (!isPlainClick(e)) return;
        e.preventDefault();
        onOpen(target.id, target.anchor, target.lines);
      }}
    >
      {children}
    </a>
  );
}

/**
 * A link to a file that isn't a document or of a type opened in its app
 * (src/board.ts): in the editor, like a path in inline code, once the main
 * process finds it. Until then, and in the live demo, marked as missing.
 */
function SourceLink({
  target,
  children,
  ...rest
}: Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "target"> & {
  target: Extract<LinkTarget, { kind: "file" | "missing" }>;
}): React.ReactElement {
  const file = useWorkspaceFile([target.location], target.lines);
  const name = target.location.slice(target.location.lastIndexOf("/") + 1);
  const missing =
    target.kind === "file" && !window.markdownApi
      ? `Folio doesn't open ${name.slice(name.lastIndexOf("."))} files from documents: ${target.location}`
      : `Not found in workspace: ${target.location}`;
  return (
    <>
      <a
        {...rest}
        {...(file === null
          ? { className: styles.missingLink, "aria-disabled": true }
          : { href: `#${encodeURIComponent(target.location)}` })}
        title={file === null ? missing : file.title}
        onClick={(e) => {
          e.preventDefault();
          file?.open();
        }}
      >
        {children}
        {file?.inEditor === true && <ExternalLinkIcon label="(opens in your editor)" />}
      </a>
      <Copied file={file} />
    </>
  );
}

/** Inline code in a link's text is part of the link, not a link of its own. */
export default function MarkdownLink(props: React.AnchorHTMLAttributes<HTMLAnchorElement> & ExtraProps): React.ReactElement {
  return (
    <InLinkContext.Provider value={true}>
      <LinkByKind {...props} />
    </InLinkContext.Provider>
  );
}

function LinkByKind({
  href,
  children,
  node: _node,
  target: _target,
  ...rest
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & ExtraProps): React.ReactElement {
  const handlers = useContext(LinkContext);
  const target = href !== undefined && handlers ? handlers.resolve(href) : null;
  if (handlers?.kinds !== undefined && (target === null || !handlers.kinds.has(target.kind))) {
    return (
      <span className={rest.className} title={href}>
        {children}
      </span>
    );
  }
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
        <DocumentLink {...rest} target={target} onOpen={handlers.onOpenDocument}>
          {children}
        </DocumentLink>
      );

    case "file": {
      const name = target.location.slice(target.location.lastIndexOf("/") + 1);
      if (!target.openable) return <SourceLink {...rest} target={target}>{children}</SourceLink>;
      const desktopApi = window.markdownApi;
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
      return <SourceLink {...rest} target={target}>{children}</SourceLink>;
  }
}

/** After a link that leaves Folio. No text, so highlights don't see it. */
export function ExternalLinkIcon({ label = "(opens in browser)" }: { label?: string }): React.ReactElement {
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
