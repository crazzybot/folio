/**
 * screenshots.ts — Screenshots on notes, replies and messages
 * (docs/design/note-screenshots.md): which pasted or dropped files are
 * images, and preparing one for the Folio server, scaled down and encoded
 * again. The box that takes them is components/Screenshots.tsx.
 */

import { IMAGE_ONLY_TEXT, imagesOf, MAX_IMAGE_EDGE, MAX_IMAGES } from "../../packages/core/src/markTypes";
import type { Highlight, NoteImage } from "../../packages/core/src/markTypes";

export { IMAGE_ONLY_TEXT, imagesOf, MAX_IMAGES };

/** What's taken; SVG is markup, not a picture. */
const TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
/** A larger PNG is stored as JPEG. */
export const MAX_PNG_BYTES = 2 * 1024 * 1024;
const JPEG_QUALITY = 0.9;

export const isScreenshot = (file: Pick<File, "type">): boolean => TYPES.has(file.type);

/** `width` × `height` with the long edge at most `max`, in whole pixels; never scaled up. */
export function scaledSize(width: number, height: number, max = MAX_IMAGE_EDGE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * The images a paste adds. None when there's text too, as from a
 * spreadsheet: the text is pasted. A file copied in Finder comes with its
 * name as the text, and is the image.
 */
export function pastedImages(data: Pick<DataTransfer, "files" | "getData"> | null): File[] {
  if (data === null) return [];
  const files = [...data.files];
  const text = data.getData("text/plain").trim();
  const names = files.map((f) => f.name).join("\n");
  if (text !== "" && text.split(/[\r\n]+/).join("\n") !== names) return [];
  return files.filter(isScreenshot);
}

/** Whether two lists show the same images with the same captions. */
export function sameImages(a: readonly NoteImage[], b: readonly NoteImage[]): boolean {
  return a.length === b.length && a.every((image, i) => image.sha1 === b[i]?.sha1 && (image.caption ?? "").trim() === (b[i]?.caption ?? "").trim());
}

/** The text a note is saved with: its own, or the stand-in for screenshots with no words; null for neither. */
export function textWith(text: string, images: readonly NoteImage[]): string | null {
  return text.trim() !== "" ? text : images.length > 0 ? IMAGE_ONLY_TEXT : null;
}

/** How many screenshots the text a card shows has: the thread's latest message, or the note. */
export function shownCount(h: Pick<Highlight, "images" | "replies">): number {
  return imagesOf(h.replies?.[h.replies.length - 1] ?? h).length;
}

/** "1 screenshot", "3 screenshots". */
export const countLabel = (count: number): string => `${count} screenshot${count === 1 ? "" : "s"}`;

/**
 * `file` decoded, scaled to MAX_IMAGE_EDGE and encoded again, which also
 * drops its metadata, such as a photo's location: PNG, or JPEG when that's
 * over MAX_PNG_BYTES. Rejects when it can't be decoded.
 */
export async function prepareImage(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = scaledSize(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("No canvas to draw the image on");
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    const png = await canvas.convertToBlob({ type: "image/png" });
    if (png.size <= MAX_PNG_BYTES) return png;
    // JPEG has no transparency: white behind it, not black
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    return await canvas.convertToBlob({ type: "image/jpeg", quality: JPEG_QUALITY });
  } finally {
    bitmap.close();
  }
}

/** The icon beside a card's or inline note's text: a picture. Drawn in a 16×16 box. */
export const SCREENSHOT_ICON_PATH = "M2 3h12v10H2zM2.5 11.5l3.5-4 2.75 3 1.75-1.75 3 2.75M10.75 6v.01";
