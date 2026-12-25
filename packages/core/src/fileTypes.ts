/**
 * fileTypes.ts — The workspace's files as the Files tab shows them
 * (docs/design/all-files.md): what the server answers, and which names are
 * temporary or may hold secrets.
 *
 * Without Node, so the frontend compiles it too.
 */

/** One row of a folder: a folder or a file, by its place in the workspace. */
export interface FileEntry {
  name: string;
  /** Workspace-relative, "/"-separated. */
  location: string;
  kind: "folder" | "file";
  /** git ignores it: shown dimmed. */
  ignored?: true;
}

/** Files whose name or path matches a query. */
export interface FileMatches {
  files: FileEntry[];
  /** There are more than the ones listed. */
  more: boolean;
}

/** What a file's page shows. `text` only for `kind: "text"`. */
export type FileContent = {
  location: string;
  /** Bytes. */
  size: number;
  /** ISO 8601: a new one means a new version. */
  modified: string;
} & ({ kind: "text"; text: string } | { kind: "image" | "large" | "binary" | "secret" });

/** Larger text isn't shown. */
export const MAX_TEXT_BYTES = 1024 * 1024;
export const MAX_FOUND = 200;

// Caches DEFAULT_SKIP_DIRS doesn't have, and files no reader looks for
const TEMPORARY_FOLDERS: ReadonlySet<string> = new Set([".turbo", ".parcel-cache", ".nyc_output", ".eggs"]);
const TEMPORARY_FILE = /^(?:\.DS_Store|Thumbs\.db)$|\.(?:pyc|swp|tsbuildinfo)$|~$/i;
// Usually build output, but some projects keep sources or documentation in a
// folder of this name: temporary only when git ignores it
const BUILD_FOLDERS: ReadonlySet<string> = new Set(["dist", "build", "out", "target", "coverage", "tmp", "temp"]);
const BUILD_FILE = /\.(?:log|tmp)$/i;

/** Never listed. */
export function isTemporary(name: string, folder: boolean): boolean {
  return folder ? TEMPORARY_FOLDERS.has(name) : TEMPORARY_FILE.test(name);
}

/** Not listed when git ignores it. */
export function isTemporaryIfIgnored(name: string, folder: boolean): boolean {
  return folder ? BUILD_FOLDERS.has(name) : BUILD_FILE.test(name);
}

const SECRET_FILE =
  /^\.env(?:\..+)?$|\.(?:pem|key|p12|pfx|jks|keystore)$|^id_(?:rsa|dsa|ecdsa|ed25519)$|^\.(?:npmrc|netrc|pgpass|htpasswd|git-credentials)$|^credentials(?:\.json)?$/i;
const SECRET_EXAMPLE = /^\.env\.(?:example|sample|template|dist)$/i;

/** By name, a file that may hold passwords or keys: its content is shown only when asked for. */
export function mayHoldSecrets(name: string): boolean {
  return SECRET_FILE.test(name) && !SECRET_EXAMPLE.test(name);
}
