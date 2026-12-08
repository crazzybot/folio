/**
 * linkedFileTypes.ts — The kinds of file a document's link may open
 * ([report](report.pdf)): in its default app on the desktop
 * (desktop/src/files.ts), in a new tab in the live demo. The frontend uses
 * the same list to show which links open (frontend/src/links.ts).
 *
 * A document can link to anything, and documents aren't trusted (a cloned
 * repository could link to `install.command`), so only these kinds of file
 * open: documents, data, office files, images and media. Never HTML or SVG
 * (they'd run scripts from a local file), executables, scripts, launchers
 * (.command, .webloc, .app), archives, disk images or macro-enabled Office
 * files; not .key either (Keynote, but also private keys).
 *
 * Without Node, so the frontend compiles it too.
 */

/** Lowercase, with the dot, as path.extname gives them. */
export const LINKED_FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  // documents and data
  ".pdf", ".txt", ".log", ".csv", ".tsv", ".json", ".yaml", ".yml", ".xml", ".rtf", ".epub",
  // office
  ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".odp", ".pages", ".numbers",
  // images
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".ico", ".heic", ".tif", ".tiff",
  // audio and video
  ".mp3", ".m4a", ".aac", ".wav", ".flac", ".ogg", ".mp4", ".m4v", ".mov", ".webm",
]);
