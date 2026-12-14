/**
 * CodeReference.tsx — Files of the workspace that aren't documents, opened
 * in the editor on a click (docs/design/handoffs.md): a path in inline code,
 * `src/board.ts:41-48`, in a message or a document, and a document's link to
 * a source file. Plain until the main process says the file is in the
 * workspace, and it checks again before opening. Without an editor a click
 * copies the path: the default app could run a script.
 *
 * Found or not, the same elements are drawn: only their attributes change,
 * and an icon with no text says it opens in the editor. No button:
 * highlights are anchored in the document's text.
 */

import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import type { InlinePath } from "../messageLinks";
import { MessageLinksContext } from "../messageLinksContext";
import type { LineRange } from "../sourceLines";
import { DocumentLink, ExternalLinkIcon } from "./MarkdownLink";
import styles from "./CodeReference.module.css";

const COPIED_MS = 1500;
/** Pressed and released further apart than this is a drag, not a click. */
const DRAG_PX = 4;

/** Inside a link, inline code isn't a link of its own. */
export const InLinkContext = createContext(false);

export interface WorkspaceFile {
  title: string;
  /** A click opens the editor; without one, it copies the path. */
  inEditor: boolean;
  copied: boolean;
  open: () => void;
}

/** The first of `locations` that's a file of the workspace, or null: none is, it isn't known yet, or not the desktop app. */
export function useWorkspaceFile(locations: readonly string[], lines: LineRange | undefined): WorkspaceFile | null {
  const code = useContext(MessageLinksContext)?.code;
  const find = code?.find;
  const [found, setFound] = useState<{ key: string; location: string; path: string } | null>(null);
  const [copied, setCopied] = useState(false);
  // One string, so a new array with the same places doesn't ask again
  const key = locations.join("\n");

  useEffect(() => {
    if (find === undefined || key === "") return;
    let cancelled = false;
    void (async () => {
      for (const location of key.split("\n")) {
        const path = await find(location);
        if (cancelled) return;
        if (path !== null) {
          setFound({ key, location, path });
          return;
        }
      }
      setFound(null);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [find, key]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  if (code === undefined || found === null || found.key !== key) return null;
  const { location, path } = found;
  if (code.editor === null) {
    return {
      title: `Copy Path: ${path}\nTo open it here, choose an editor in Settings`,
      inEditor: false,
      copied,
      open: () => void navigator.clipboard.writeText(path).then(() => setCopied(true), () => undefined),
    };
  }
  return {
    title: `Open ${path}${lines === undefined ? "" : ` at line ${lines.start}`} in ${code.editor}`,
    inEditor: true,
    copied,
    open: () => void code.open(location, lines?.start),
  };
}

/** Says the path was copied; not the document's text. */
export function Copied({ file }: { file: WorkspaceFile | null }): React.ReactElement | null {
  return file?.copied === true ? (
    <span role="status" data-marks-skip="">
      {" "}
      Copied
    </span>
  ) : null;
}

function FileCode({ path, children, ...rest }: React.HTMLAttributes<HTMLElement> & { path: Extract<InlinePath, { kind: "files" }> }): React.ReactElement {
  const file = useWorkspaceFile(path.locations, path.lines);
  const pressed = useRef<{ x: number; y: number } | null>(null);
  const link: React.HTMLAttributes<HTMLElement> =
    file === null
      ? {}
      : {
          className: styles.file,
          role: "link",
          tabIndex: 0,
          title: file.title,
          onPointerDown: (e) => {
            pressed.current = { x: e.clientX, y: e.clientY };
            // Chromium often loses a selection started in an element the press
            // focuses: for the keyboard only, then
            const el = e.currentTarget;
            el.removeAttribute("tabindex");
            const restore = () => {
              el.tabIndex = 0;
              window.removeEventListener("pointerup", restore);
              window.removeEventListener("pointercancel", restore);
            };
            window.addEventListener("pointerup", restore);
            window.addEventListener("pointercancel", restore);
          },
          onClick: (e) => {
            // Selecting text in it, to highlight, ends with a click too. Not told
            // by the selection: one started at its edge can come out empty
            const from = pressed.current;
            pressed.current = null;
            if (from === null || Math.hypot(e.clientX - from.x, e.clientY - from.y) <= DRAG_PX) file.open();
          },
          onKeyDown: (e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            file.open();
          },
        };
  return (
    <>
      <code {...rest} {...link}>
        {children}
        {file?.inEditor === true && <ExternalLinkIcon label="(opens in your editor)" />}
      </code>
      <Copied file={file} />
    </>
  );
}

/** Inline code, as a link when `path` says it names a document or a file. */
export default function CodeReference({ path, children, ...rest }: React.HTMLAttributes<HTMLElement> & { path: InlinePath | null }): React.ReactElement {
  const links = useContext(MessageLinksContext);
  const inLink = useContext(InLinkContext);
  if (path === null || links === null || inLink) return <code {...rest}>{children}</code>;
  if (path.kind === "files") {
    return (
      <FileCode {...rest} path={path}>
        {children}
      </FileCode>
    );
  }
  return (
    <DocumentLink target={path} onOpen={links.onOpenDocument} className={styles.document}>
      <code {...rest}>{children}</code>
    </DocumentLink>
  );
}
