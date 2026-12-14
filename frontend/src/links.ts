/**
 * links.ts — Classifies hrefs found inside a markdown document.
 *
 * Relative links resolve against the current document's folder (a leading
 * "/" means the workspace root), the same way GitHub resolves links between
 * files in a repository.
 */

import { LINKED_FILE_EXTENSIONS } from "../../packages/core/src/linkedFileTypes";
import type { LineRange } from "./sourceLines";

export type LinkTarget =
  /** "#section" — a heading in the current document */
  | { kind: "anchor"; anchor: string }
  /** "other.md", "../guide.md#setup" — another document in the workspace */
  | { kind: "document"; id: string; anchor: string | null; lines?: LineRange }
  /** "https://…", "mailto:…" — opens outside the app */
  | { kind: "external"; href: string }
  /** "data.csv", "../report.pdf" — another kind of file in the workspace */
  | { kind: "file"; location: string; openable: boolean; lines?: LineRange }
  /** A relative link to something that isn't a workspace document */
  | { kind: "missing"; location: string; lines?: LineRange };

// RFC 3986 scheme ("https:", "mailto:", …) or a protocol-relative "//host"
const EXTERNAL_HREF = /^([a-z][a-z\d+.-]*:|\/\/)/i;

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** "src/board.ts:41" or "…:41-48": the path and its lines; the path alone otherwise. */
export function splitLines(path: string): { path: string; lines?: LineRange } {
  const match = /^(.+):([1-9]\d{0,6})(?:-([1-9]\d{0,6}))?$/.exec(path);
  if (match?.[1] === undefined) return { path };
  const start = Number(match[2]);
  const end = match[3] === undefined ? start : Number(match[3]);
  return end < start ? { path } : { path: match[1], lines: { start, end } };
}

/** The lines a link to code names as GitHub does: "#L41", "#L41-L48". */
function anchorLines(anchor: string | null): LineRange | undefined {
  const match = /^L([1-9]\d{0,6})(?:-L?([1-9]\d{0,6}))?$/.exec(anchor ?? "");
  if (match === null) return undefined;
  const start = Number(match[1]);
  return { start, end: Math.max(start, Number(match[2] ?? start)) };
}

/** The folder of a location, "" at the workspace's root. */
export function folderOf(location: string | null): string {
  return location === null ? "" : location.slice(0, Math.max(0, location.lastIndexOf("/")));
}

/** Join `path` onto `baseDir` and collapse "." / ".." — null if it escapes the root. */
export function resolvePath(baseDir: string, path: string): string | null {
  const segments = path.startsWith("/") ? [] : baseDir.split("/").filter(Boolean);
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (segments.length === 0) return null;
      segments.pop();
    } else {
      segments.push(segment);
    }
  }
  return segments.join("/");
}

/**
 * Classify `href` as it appears in the document at `currentLocation`.
 * `idsByLocation` maps workspace-relative paths to document ids.
 */
export function resolveLink(
  href: string,
  currentLocation: string | null,
  idsByLocation: ReadonlyMap<string, string>,
): LinkTarget | null {
  const trimmed = href.trim();
  if (trimmed === "") return null;
  if (EXTERNAL_HREF.test(trimmed)) return { kind: "external", href: trimmed };

  const hashIndex = trimmed.indexOf("#");
  const anchor = hashIndex >= 0 ? safeDecode(trimmed.slice(hashIndex + 1)) || null : null;
  const pathPart = (hashIndex >= 0 ? trimmed.slice(0, hashIndex) : trimmed).split("?")[0] ?? "";

  // "#section" (or "?x#section") — stays in this document
  if (pathPart === "") return anchor !== null ? { kind: "anchor", anchor } : null;

  const { path, lines: pathLines } = splitLines(safeDecode(pathPart));
  const location = resolvePath(folderOf(currentLocation), path);
  if (location === null || location === "") {
    return { kind: "missing", location: safeDecode(pathPart) };
  }

  // Extension-less links ("guide", "docs/setup") — try the markdown file
  const id =
    idsByLocation.get(location) ??
    idsByLocation.get(`${location}.md`) ??
    idsByLocation.get(`${location}.markdown`);
  if (id === undefined) {
    // A file name with a (non-markdown) extension: some other file, opened
    // outside the viewer if it exists and is a safe type
    const name = location.slice(location.lastIndexOf("/") + 1);
    const hasExtension = name.lastIndexOf(".") > 0;
    const isMarkdown = /\.(md|markdown)$/i.test(name);
    const lines = pathLines ?? anchorLines(anchor);
    const at = lines === undefined ? {} : { lines };
    if (!hasExtension || isMarkdown) return { kind: "missing", location, ...at };
    const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
    return { kind: "file", location, openable: LINKED_FILE_EXTENSIONS.has(`.${extension}`), ...at };
  }

  if (pathLines !== undefined) return { kind: "document", id, anchor: null, lines: pathLines };
  if (location === currentLocation && anchor !== null) return { kind: "anchor", anchor };
  return { kind: "document", id, anchor };
}

export type ImageSource =
  /** "https://…" — loaded as it is */
  | { kind: "url"; src: string }
  /** "img/diagram.png" — a file in the workspace */
  | { kind: "workspace"; location: string };

/**
 * Resolve an image `src` as it appears in the document at `currentLocation`:
 * URLs with a scheme are used as they are, relative paths become a workspace
 * location. Null when the path escapes the workspace.
 */
export function resolveImageSrc(src: string, currentLocation: string | null): ImageSource | null {
  const trimmed = src.trim();
  if (trimmed === "") return null;
  if (EXTERNAL_HREF.test(trimmed)) return { kind: "url", src: trimmed };

  const pathPart = trimmed.split(/[?#]/)[0] ?? "";
  const location = resolvePath(folderOf(currentLocation), safeDecode(pathPart));
  if (location === null || location === "") return null;
  return { kind: "workspace", location };
}
