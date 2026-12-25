/**
 * FilePage.tsx — A file that isn't a document, to look at
 * (docs/design/all-files.md): text with line numbers and colours, a picture,
 * or what the file is and what opens it. Nothing in it is rendered: HTML is
 * its source, and an SVG a picture.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LINKED_FILE_EXTENSIONS } from "../../../packages/core/src/linkedFileTypes";
import { fetchFile, workspaceFileUrl } from "../api";
import { countLines, formatSize, languageOf } from "../files";
import type { FileContent } from "../types";
import { useFilesChange } from "../useFileFolders";
import { useFindInFile } from "../useFindInFile";
import styles from "./FilePage.module.css";
import FindBar from "./FindBar";

/** Longer text isn't coloured: it would hold the window. */
const MAX_COLORED = 200 * 1024;
const COPIED_MS = 1500;

interface FilePageProps {
  /** Workspace-relative. Mounted anew for each file. */
  location: string;
  /** What Copy Path copies. */
  path: string;
  /** Opens it in the editor, and the button's label; null without an editor. */
  editor: { label: string; open: () => void } | null;
  /** Opens it in its default app: the desktop app only. */
  onOpenInApp: (() => void) | null;
}

type Loaded = { status: "loading" } | { status: "error"; message: string } | { status: "done"; file: FileContent };

export default function FilePage({ location, path, editor, onOpenInApp }: FilePageProps): React.ReactElement {
  const name = location.slice(location.lastIndexOf("/") + 1);
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [showSecret, setShowSecret] = useState(false);
  // Raised when files change: the file is read again, in place
  const [version, setVersion] = useState(0);
  useFilesChange(true, useCallback(() => setVersion((v) => v + 1), []));

  useEffect(() => {
    let cancelled = false;
    fetchFile(location, showSecret).then(
      (file) => {
        if (cancelled) return;
        setLoaded((prev) =>
          prev.status === "done" && prev.file.kind === file.kind && prev.file.modified === file.modified && prev.file.size === file.size ? prev : { status: "done", file },
        );
      },
      (err: unknown) => {
        if (cancelled) return;
        const gone = err instanceof Error && err.message === "File not found";
        setLoaded({ status: "error", message: gone ? "This file isn't in the workspace, or was moved or deleted." : "Couldn't read this file." });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [location, showSecret, version]);

  const file = loaded.status === "done" ? loaded.file : null;
  const text = file?.kind === "text" ? file.text : null;
  const lines = useMemo(() => (text === null ? 0 : countLines(text)), [text]);

  // ── Colours, once the highlighter is loaded; the plain text until then ──────
  const [colored, setColored] = useState<{ text: string; nodes: React.ReactNode[] | null } | null>(null);
  useEffect(() => {
    const language = languageOf(name);
    if (text === null || language === null || text.length > MAX_COLORED) return;
    let cancelled = false;
    void import("../codeColors")
      .then(({ colorCode }) => !cancelled && setColored({ text, nodes: colorCode(text, language) }))
      .catch(() => {
        // Not loaded: it stays plain
      });
    return () => {
      cancelled = true;
    };
  }, [text, name]);
  const nodes = colored !== null && colored.text === text ? colored.nodes : null;

  const scrollRef = useRef<HTMLDivElement>(null);
  const codeRef = useRef<HTMLElement>(null);
  const find = useFindInFile(codeRef, scrollRef, text, nodes);

  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const extension = name.includes(".") ? name.slice(name.lastIndexOf(".")).toLowerCase() : "";
  const opensInApp = onOpenInApp !== null && LINKED_FILE_EXTENSIONS.has(extension);
  const openButtons = (
    <>
      {opensInApp && (
        <button type="button" className={styles.button} onClick={onOpenInApp}>
          Open in default app
        </button>
      )}
      {editor !== null && file?.kind !== "image" && !(opensInApp && file?.kind === "binary") && (
        <button type="button" className={styles.button} onClick={editor.open}>
          {editor.label}
        </button>
      )}
    </>
  );

  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        <span className={styles.summary}>
          {file !== null && formatSize(file.size)}
          {text !== null && ` · ${lines} ${lines === 1 ? "line" : "lines"}`}
          {file !== null && " · read-only"}
        </span>
        {editor !== null && (
          <button type="button" className={styles.button} onClick={editor.open}>
            {editor.label}
          </button>
        )}
        <button type="button" className={styles.button} onClick={() => void navigator.clipboard.writeText(path).then(() => setCopied(true), () => undefined)}>
          <span role="status">{copied ? "Copied" : "Copy Path"}</span>
        </button>
      </div>
      <div className={styles.body}>
        {find.open && text !== null && (
          <FindBar
            query={find.query}
            onQueryChange={find.setQuery}
            current={find.index}
            total={find.total}
            onNext={find.next}
            onPrevious={find.previous}
            onClose={find.close}
            inputRef={find.inputRef}
          />
        )}
        <div className={styles.scroller} ref={scrollRef} tabIndex={-1}>
          {loaded.status === "loading" && (
            <div className={styles.centered} aria-live="polite" aria-busy="true">
              Loading file…
            </div>
          )}
          {loaded.status === "error" && (
            <div className={styles.centered} role="alert">
              {loaded.message}
            </div>
          )}
          {text !== null && (
            <div className={styles.code}>
              <pre className={styles.numbers} aria-hidden="true">
                {Array.from({ length: lines }, (_, i) => i + 1).join("\n")}
              </pre>
              <pre className={styles.text}>
                <code ref={codeRef} className="hljs" aria-label={name}>
                  {nodes ?? text}
                </code>
              </pre>
            </div>
          )}
          {file?.kind === "image" && (
            <div className={styles.centered}>
              {/* The time: a changed picture is asked for again */}
              <img className={styles.image} src={`${workspaceFileUrl(location)}?v=${encodeURIComponent(file.modified)}`} alt={name} />
            </div>
          )}
          {file !== null && file.kind !== "text" && file.kind !== "image" && (
            <div className={styles.centered}>
              <span className={styles.name}>{name}</span>
              <span>
                {file.kind === "secret"
                  ? "This file may hold passwords or keys, so its content isn't shown until you ask."
                  : file.kind === "large"
                    ? "This file is too large to show here."
                    : "This kind of file can't be shown here."}
              </span>
              {file.kind === "secret" ? (
                <button type="button" className={styles.button} onClick={() => setShowSecret(true)}>
                  Show
                </button>
              ) : (
                openButtons
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
