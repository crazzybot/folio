import { fileURLToPath } from "node:url";
import path from "node:path";

/** tests/fixtures at the repo root. */
export const FIXTURES = fileURLToPath(new URL("../../../tests/fixtures", import.meta.url));
export const WORKSPACE = path.join(FIXTURES, "workspace");
export const SKIP = { skipDirs: new Set([".git", "node_modules"]) };

/** The start of a PNG of this size: enough to be read as one. */
export function png(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "latin1");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

/** The start of a JPEG of this size: a comment segment, then the frame header. */
export function jpeg(width: number, height: number): Buffer {
  const frame = Buffer.from([0xff, 0xc0, 0, 17, 8, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  frame.writeUInt16BE(height, 5);
  frame.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xfe, 0, 4, 1, 2]), frame]);
}
