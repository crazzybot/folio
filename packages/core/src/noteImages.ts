/**
 * noteImages.ts — The screenshots on notes, replies and messages
 * (docs/design/note-screenshots.md): one file per image in
 * <dataDir>/images, named by the SHA-1 of its bytes, so the same screenshot
 * on two notes is kept once. The records point at them (NoteImage in
 * markTypes.ts).
 *
 * The bytes come from a page, which scales and encodes them first. The type
 * and the size are read from the bytes, never from what the page says.
 */

import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { MAX_IMAGE_EDGE, noteImageName } from "./markTypes";
import type { NoteImage } from "./markTypes";
import { sha1Of } from "./snapshots";

/** The largest image kept; also the upload's limit. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const NOTE_IMAGE_TYPES: Record<NoteImage["type"], string> = { png: "image/png", jpg: "image/jpeg" };

const NAME = /^([0-9a-f]{40})\.(?:png|jpg)$/;
const DRAFT_MS = 24 * 60 * 60_000;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** An image refused: what's wrong with it. */
export class ImageError extends Error {}

function pngSize(bytes: Buffer): { width: number; height: number } | null {
  // The header is always the first chunk
  if (bytes.length < 24 || bytes.toString("latin1", 12, 16) !== "IHDR") return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function jpegSize(bytes: Buffer): { width: number; height: number } | null {
  let at = 2;
  while (at + 9 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1] as number;
    // A frame header, whatever the encoding: not a Huffman table (C4), JPG (C8) or arithmetic table (CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    }
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return null;
}

/** What `bytes` are, by their first ones: a PNG or JPEG and its size, or null for anything else. */
export function imageInfo(bytes: Buffer): Pick<NoteImage, "type" | "width" | "height"> | null {
  const type = bytes.subarray(0, PNG.length).equals(PNG) ? "png" : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "jpg" : null;
  if (type === null) return null;
  const size = type === "png" ? pngSize(bytes) : jpegSize(bytes);
  return size === null || size.width === 0 || size.height === 0 ? null : { type, ...size };
}

export class NoteImages {
  readonly folder: string;

  constructor(dataDir: string) {
    this.folder = path.join(dataDir, "images");
  }

  /** The file `image` is kept in, whether or not it's there. */
  file(image: Pick<NoteImage, "sha1" | "type">): string {
    return path.join(this.folder, noteImageName(image));
  }

  /** Keep `bytes`; resolves to the image, for a record to point at. */
  async save(bytes: Buffer): Promise<NoteImage> {
    if (bytes.length > MAX_IMAGE_BYTES) throw new ImageError("The image is too large");
    const info = imageInfo(bytes);
    if (info === null) throw new ImageError("Only PNG and JPEG images can be kept");
    if (Math.max(info.width, info.height) > MAX_IMAGE_EDGE) throw new ImageError(`An image can be at most ${MAX_IMAGE_EDGE} px on a side`);
    const image: NoteImage = { sha1: sha1Of(bytes), ...info };
    const file = this.file(image);
    // Kept already: its time is renewed, so `collect` gives this draft its day too
    const time = new Date();
    if (await fs.utimes(file, time, time).then(() => true, () => false)) return image;
    await fs.mkdir(this.folder, { recursive: true });
    const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    await fs.writeFile(tmp, bytes);
    await fs.rename(tmp, file);
    return image;
  }

  /** Whether `image` is in the folder. */
  has(image: Pick<NoteImage, "sha1" | "type">): Promise<boolean> {
    return fs.access(this.file(image)).then(() => true, () => false);
  }

  /** The image named by `sha1`, or null: also for a name that isn't one. */
  async read(sha1: unknown): Promise<{ bytes: Buffer; type: NoteImage["type"] } | null> {
    if (typeof sha1 !== "string" || !/^[0-9a-f]{40}$/.test(sha1)) return null;
    for (const type of ["png", "jpg"] as const) {
      const bytes = await fs.readFile(this.file({ sha1, type })).catch(() => null);
      if (bytes !== null) return { bytes, type };
    }
    return null;
  }

  /**
   * Delete the images not in `keep` stored more than a day ago: one stored
   * since may be on a note still being written. Resolves to how many went.
   */
  async collect(keep: ReadonlySet<string>, now = Date.now()): Promise<number> {
    let removed = 0;
    for (const name of await fs.readdir(this.folder).catch(() => [])) {
      const sha1 = NAME.exec(name)?.[1];
      // Other files (a write's leftover temp file) are left alone
      if (sha1 === undefined || keep.has(sha1)) continue;
      const file = path.join(this.folder, name);
      const stored = await fs.stat(file).then((s) => s.mtimeMs, () => now);
      if (now - stored < DRAFT_MS) continue;
      await fs.rm(file, { force: true });
      removed++;
    }
    return removed;
  }
}

/**
 * Every SHA-1 written in a record that can point at an image: the marks, the
 * requests and the messages waiting for an agent. Read from their text, so a
 * record this version can't parse (a newer one's) keeps its images too.
 * Rejects when a record can't be read: nothing should be deleted then.
 */
export async function mentionedImages(dataDir: string): Promise<Set<string>> {
  const found = new Set<string>();
  for (const kind of ["marks", "requests", "agents"]) {
    const folder = path.join(dataDir, kind);
    for (const name of await namesIn(folder)) {
      if (!name.endsWith(".json")) continue;
      const text = await fs.readFile(path.join(folder, name), "utf8").catch(ifMissing(""));
      for (const [sha1] of text.matchAll(/\b[0-9a-f]{40}\b/g)) found.add(sha1);
    }
  }
  return found;
}

function ifMissing<T>(value: T): (err: NodeJS.ErrnoException) => T {
  return (err) => {
    if (err.code === "ENOENT") return value;
    throw err;
  };
}

function namesIn(folder: string): Promise<string[]> {
  return fs.readdir(folder).catch(ifMissing<string[]>([]));
}
