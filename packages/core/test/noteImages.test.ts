import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { MarksStore } from "../src/marks";
import type { DocumentNote, Highlight } from "../src/marks";
import { IMAGE_ONLY_TEXT, noteImage } from "../src/markTypes";
import { imageInfo, NoteImages } from "../src/noteImages";
import { formatReviewNotes } from "../src/reviewNotes";
import { jpeg, png } from "./fixtures";

let dataDir: string;
let images: NoteImages;
let store: MarksStore;
let file: string;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "folio-images-"));
  images = new NoteImages(dataDir);
  store = new MarksStore(dataDir);
  file = path.join(mkdtempSync(path.join(os.tmpdir(), "folio-docs-")), "spec.md");
  writeFileSync(file, "# Spec\n\nThe toolbar wraps.\n");
});

const highlight = () =>
  store.addHighlight(file, { color: "yellow", quote: { exact: "The toolbar wraps." }, position: { start: 5, end: 23 } });

describe("NoteImages", () => {
  it("reads the type and size from the bytes", () => {
    expect(imageInfo(png(800, 600))).toEqual({ type: "png", width: 800, height: 600 });
    expect(imageInfo(jpeg(640, 480))).toEqual({ type: "jpg", width: 640, height: 480 });
    for (const other of ["<svg xmlns='http://www.w3.org/2000/svg'/>", "GIF89a", "", "\xff\xd8"]) {
      expect(imageInfo(Buffer.from(other, "latin1"))).toBeNull();
    }
  });

  it("keeps an image once, named by its content", async () => {
    const a = await images.save(png(800, 600));
    const b = await images.save(png(800, 600));
    expect(b).toEqual(a);
    expect(readdirSync(images.folder)).toEqual([`${a.sha1}.png`]);
    expect((await images.read(a.sha1))?.bytes.equals(png(800, 600))).toBe(true);
  });

  it("refuses what isn't a PNG or JPEG, and one too large", async () => {
    await expect(images.save(Buffer.from("<svg/>"))).rejects.toThrow("Only PNG and JPEG");
    await expect(images.save(png(2001, 10))).rejects.toThrow("2000 px");
    await expect(images.save(Buffer.concat([png(10, 10), Buffer.alloc(5 * 1024 * 1024)]))).rejects.toThrow("too large");
    expect(existsSync(images.folder)).toBe(false);
  });

  it("reads nothing for a name that isn't one", async () => {
    for (const name of ["../marks/x", "", null, "a".repeat(39)]) expect(await images.read(name)).toBeNull();
  });
});

describe("images on marks", () => {
  it("keeps a note's images through other changes, and drops them with the note", async () => {
    const h = await highlight();
    const image = { ...(await images.save(png(800, 600))), caption: "At 375 px" };
    const noted = await store.updateHighlight(file, h.id, { note: "It wraps", images: [image] });
    expect(noted.images).toEqual([image]);
    expect((await store.updateHighlight(file, h.id, { color: "blue" })).images).toEqual([image]);
    expect((await store.updateHighlight(file, h.id, { note: "Still" })).images).toEqual([image]);
    const cleared = await store.updateHighlight(file, h.id, { note: null });
    expect(cleared.images).toBeUndefined();
    expect(cleared.note).toBeNull();
  });

  it("gives a note that's only a screenshot its text", async () => {
    const h = await highlight();
    const image = await images.save(png(800, 600));
    expect((await store.updateHighlight(file, h.id, { images: [image] })).note).toBe(IMAGE_ONLY_TEXT);
    expect((await store.updateHighlight(file, h.id, { note: null, images: [image] })).note).toBe(IMAGE_ONLY_TEXT);
    expect(await store.setNote(file, { text: null, requestedStatus: null, images: [image] })).toMatchObject({ text: IMAGE_ONLY_TEXT, images: [image] });
    const replied = (await store.reply(file, h.id, { author: { kind: "user" }, text: "", images: [image] })) as Highlight;
    expect(replied.replies?.[0]).toMatchObject({ text: IMAGE_ONLY_TEXT, images: [image] });
  });

  it("opens a sent note again when its images change", async () => {
    const h = await highlight();
    const image = await images.save(png(800, 600));
    await store.updateHighlight(file, h.id, { note: "It wraps", state: "sent" });
    expect((await store.updateHighlight(file, h.id, { note: "It wraps", images: [] })).state).toBe("sent");
    expect((await store.updateHighlight(file, h.id, { note: "It wraps", images: [image] })).state).toBeUndefined();
  });

  it("refuses a sixth image, one that isn't kept, and an agent's", async () => {
    const h = await highlight();
    const image = await images.save(png(800, 600));
    await expect(store.updateHighlight(file, h.id, { note: "x", images: Array(6).fill(image) })).rejects.toThrow("at most 5");
    await expect(store.updateHighlight(file, h.id, { note: "x", images: [{ ...image, sha1: "0".repeat(40) }] })).rejects.toThrow("add it again");
    expect(() => store.updateHighlight(file, h.id, { images: [{ ...image, sha1: "../../x" }] })).toThrow("isn't an image");
    expect(() => store.reply(file, h.id, { author: { kind: "agent", name: "A" }, text: "x", images: [image] })).toThrow("Only the user's");
  });

  it("changes a reply's images, and keeps them when they're not given", async () => {
    const h = await highlight();
    const [a, b] = [await images.save(png(800, 600)), await images.save(jpeg(640, 480))];
    const { replies } = (await store.reply(file, h.id, { author: { kind: "user" }, text: "Here", images: [a] })) as Highlight;
    const id = replies?.[0]?.id as string;
    expect((await store.editReply(file, h.id, id, { text: "There" })).replies?.[0]).toMatchObject({ text: "There", images: [a] });
    expect((await store.editReply(file, h.id, id, { text: "There", images: [b] })).replies?.[0]?.images).toEqual([b]);
    expect((await store.editReply(file, h.id, id, { text: "There", images: [] })).replies?.[0]?.images).toBeUndefined();
  });

  it("joins the images of two documents' notes, even past 5, and lets them be kept", async () => {
    const other = path.join(path.dirname(file), "other.md");
    writeFileSync(other, "# Other\n");
    const image = await images.save(png(800, 600));
    const three = [image, image, image];
    await store.setNote(file, { text: "A", requestedStatus: null, images: three });
    await store.setNote(other, { text: "B", requestedStatus: null, images: three });
    const [id] = (await store.records()).find(([, r]) => r.path.endsWith("spec.md")) as [string, unknown];
    await store.relink(id, other);
    const note = (await store.records())[0]?.[1].documentNote as DocumentNote;
    expect(note.images).toHaveLength(6);
    expect((await store.setNote(other, { text: "C", requestedStatus: null, images: note.images }))?.images).toHaveLength(6);
  });
});

describe("images in the text", () => {
  const image = noteImage({ sha1: "a".repeat(40), type: "png", width: 10, height: 10 }) as NonNullable<ReturnType<typeof noteImage>>;
  const h = (extra: object) => ({ id: "1a2b3c4d5e6f7a8b", note: "It wraps", quote: { exact: "wraps", prefix: "", suffix: "" }, position: { start: 1, end: 6 }, ...extra });
  const doc = (highlights: ReturnType<typeof h>[], note?: object) => ({ docId: "d", path: "/w/spec.md", name: "spec.md", source: "# S\n\nIt wraps here\n", highlights, ...(note === undefined ? {} : { note: note as never }) });

  it("names each under its note, numbered through the round", () => {
    const { text, images: found } = formatReviewNotes(
      [doc([h({ images: [{ ...image, caption: "At 375 px" }] })], { text: "Overall", requestedStatus: null, images: [image] })],
      null,
      { imagesFolder: "/home/me/.folio/images" },
    );
    expect(text).toContain(`Overall: Overall\n\nScreenshot 1: /home/me/.folio/images/${"a".repeat(40)}.png\n`);
    expect(text).toContain(`   It wraps\n\n   Screenshot 2 (At 375 px): /home/me/.folio/images/${"a".repeat(40)}.png`);
    expect(found.map((f) => [f.n, f.on, f.fresh])).toEqual([[1, "the note on spec.md", true], [2, "note 1a2b3c4d", true]]);
  });

  it("tells those the agent hasn't seen from those before its last reply", () => {
    const user = { kind: "user" as const };
    const at = "2026-12-24T00:00:00Z";
    const replies = [
      { id: "1", author: { kind: "agent" as const, name: "Claude Code" }, text: "Done", at },
      { id: "2", author: user, text: "Not quite", at, images: [image] },
    ];
    const { images: found, text } = formatReviewNotes([doc([h({ images: [image], replies })])], null);
    expect(found.map((f) => f.fresh)).toEqual([false, true]);
    expect(text).toMatch(/My reply: Not quite\n\n {3}Screenshot 2: /);
  });

  it("goes with a message, and leaves out what isn't an image", () => {
    const bad = { ...image, sha1: "../x" };
    const { text, images: found } = formatReviewNotes([], null, { message: { text: "Look", id: "ab12cd34", images: [bad, image] }, imagesFolder: "C:\\Users\\me\\.folio\\images" });
    expect(text).toBe(`Message from the user (message ab12cd34): Look\n\nScreenshot 1: C:\\Users\\me\\.folio\\images\\${"a".repeat(40)}.png`);
    expect(found[0]?.on).toBe("message ab12cd34");
  });
});
