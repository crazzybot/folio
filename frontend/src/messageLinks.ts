/**
 * messageLinks.ts — What a link or a code reference in a message (a note, a
 * reply, an answer in Messages) points at, and a path in a document's inline
 * code (docs/design/handoffs.md).
 *
 * Messages are untrusted: only links to documents of the workspace are
 * followed, and a code reference only in the exact form the plugin writes.
 * Paths are relative to the workspace, where the agent works.
 */

import { folderOf, resolveLink, resolvePath, splitLines } from "./links";
import type { LinkTarget } from "./links";
import type { LineRange } from "./sourceLines";

export type DocumentTarget = Extract<LinkTarget, { kind: "document" }>;

export interface CodeReference {
  /** Relative to the workspace, "/"-separated; nothing says it exists. */
  location: string;
  lines: LineRange;
}

/** What a path in inline code names: a document, or the places to look for a file, first to last. */
export type InlinePath = DocumentTarget | { kind: "files"; locations: string[]; lines?: LineRange };

const CODE_REFERENCE = /^([^:\\\r\n]+):([1-9]\d{0,6})(?:-([1-9]\d{0,6}))?$/;

/** `src/board.ts:41` or `src/board.ts:41-48`, and nothing else in the text; null otherwise. */
export function parseCodeReference(text: string): CodeReference | null {
  const match = CODE_REFERENCE.exec(text);
  const location = match?.[1]?.replace(/^\.\//, "");
  if (location === undefined || location !== location.trim()) return null;
  // Relative, without "..": the main process checks it's inside the workspace too
  if (location.split("/").some((part) => part === "" || part === "." || part === ".." || part === "~")) return null;
  const start = Number(match?.[2]);
  const end = match?.[3] === undefined ? start : Number(match[3]);
  return end < start ? null : { location, lines: { start, end } };
}

/** The document a code reference is to, at its lines; null when it's another file. */
export function referencedDocument(reference: CodeReference, idsByLocation: ReadonlyMap<string, string>): DocumentTarget | null {
  const id = idsByLocation.get(reference.location);
  return id === undefined ? null : { kind: "document", id, anchor: null, lines: reference.lines };
}

/** A message's inline code: only a path with its lines, from the workspace's root. */
export function messageInlinePath(text: string, idsByLocation: ReadonlyMap<string, string>): InlinePath | null {
  const reference = parseCodeReference(text);
  if (reference === null) return null;
  return referencedDocument(reference, idsByLocation) ?? { kind: "files", locations: [reference.location], lines: reference.lines };
}

// Whole, without spaces or what no path in prose has; with a folder or a dot, or it's just a word
const INLINE_PATH = /^(?=.*[./])[^\s:\\*?"<>|]{1,300}$/;

/**
 * A document's inline code that could be a path, with or without lines:
 * from the workspace's root, as specs write them, else from the document's
 * folder (`./` and `../` from there only). Null when it can't be one;
 * nothing says a file exists.
 */
export function documentInlinePath(
  text: string,
  currentLocation: string | null,
  idsByLocation: ReadonlyMap<string, string>,
): InlinePath | null {
  const { path, lines } = splitLines(text);
  if (!INLINE_PATH.test(path) || /^[/~]|\/$/.test(path)) return null;
  const folders = /^\.\.?\//.test(path) ? [folderOf(currentLocation)] : ["", folderOf(currentLocation)];
  const locations = [...new Set(folders.map((folder) => resolvePath(folder, path)))].filter((l) => l !== null && l !== "") as string[];
  if (locations.length === 0) return null;
  const at = lines === undefined ? {} : { lines };
  const id = locations.map((location) => idsByLocation.get(location)).find((found) => found !== undefined);
  return id === undefined ? { kind: "files", locations, ...at } : { kind: "document", id, anchor: null, ...at };
}

function decode(href: string): string {
  try {
    return decodeURIComponent(href);
  } catch {
    return href;
  }
}

/**
 * The document a message's link is to: `docs/a.md`, `docs/a.md#heading`,
 * `docs/a.md#note-58a2c8ed`, `docs/a.md:42-48`, or the file's absolute path
 * (review notes give agents those). Null for any other link.
 */
export function resolveMessageLink(
  href: string,
  idsByLocation: ReadonlyMap<string, string>,
  workspacePath: string | null,
): DocumentTarget | null {
  const root = workspacePath === null ? null : workspacePath.replace(/\/+$/, "") + "/";
  const path = decode(href);
  const local = root !== null && path.startsWith(root) ? path.slice(root.length) : null;
  const reference = parseCodeReference(local ?? path);
  if (reference !== null) return referencedDocument(reference, idsByLocation);
  const target = resolveLink(local === null ? href : encodeURI(local), null, idsByLocation);
  return target?.kind === "document" ? target : null;
}

const NOTE_ANCHOR = /^note-([0-9a-f]{8})$/;

/** The short id of the note `#note-58a2c8ed` names (shortNoteId), or null for a heading's anchor. */
export function noteInAnchor(anchor: string | null): string | null {
  return anchor === null ? null : (NOTE_ANCHOR.exec(anchor)?.[1] ?? null);
}
