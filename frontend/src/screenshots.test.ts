import { describe, expect, it } from "vitest";
import { countLabel, IMAGE_ONLY_TEXT, isScreenshot, pastedImages, sameImages, scaledSize, shownCount, textWith } from "./screenshots";

const image = (n: number, caption?: string) => ({ sha1: String(n).repeat(40), type: "png" as const, width: 10, height: 10, ...(caption === undefined ? {} : { caption }) });
const paste = (files: File[], text = "") => pastedImages({ files: files as unknown as FileList, getData: () => text });
const shot = new File(["x"], "image.png", { type: "image/png" });

describe("scaledSize", () => {
  it("scales the long edge down to 2000 px, keeping the shape", () => {
    expect(scaledSize(4000, 2500)).toEqual({ width: 2000, height: 1250 });
    expect(scaledSize(1500, 3000)).toEqual({ width: 1000, height: 2000 });
  });

  it("leaves a smaller image, and never makes an edge 0", () => {
    expect(scaledSize(2000, 1250)).toEqual({ width: 2000, height: 1250 });
    expect(scaledSize(300, 20)).toEqual({ width: 300, height: 20 });
    expect(scaledSize(20_000, 1)).toEqual({ width: 2000, height: 1 });
  });
});

describe("pastedImages", () => {
  it("takes an image, and leaves it when text is copied with it", () => {
    expect(paste([shot])).toEqual([shot]);
    expect(paste([shot], "a\tb")).toEqual([]);
    expect(paste([], "words")).toEqual([]);
    expect(pastedImages(null)).toEqual([]);
  });

  it("takes a file copied in Finder, whose text is its name", () => {
    expect(paste([shot], "image.png")).toEqual([shot]);
  });

  it("takes PNG, JPEG, WebP and GIF, not SVG", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp", "image/gif"]) expect(isScreenshot({ type })).toBe(true);
    for (const type of ["image/svg+xml", "text/markdown", ""]) expect(isScreenshot({ type })).toBe(false);
    expect(paste([new File(["<svg/>"], "a.svg", { type: "image/svg+xml" })])).toEqual([]);
  });
});

describe("a note's screenshots", () => {
  it("compares images and captions", () => {
    expect(sameImages([image(1)], [image(1)])).toBe(true);
    expect(sameImages([image(1, "")], [image(1)])).toBe(true);
    expect(sameImages([image(1)], [image(1, "The bar")])).toBe(false);
    expect(sameImages([image(1), image(2)], [image(2), image(1)])).toBe(false);
  });

  it("gives screenshots with no words a text", () => {
    expect(textWith("Too wide", [image(1)])).toBe("Too wide");
    expect(textWith("  ", [image(1)])).toBe(IMAGE_ONLY_TEXT);
    expect(textWith("  ", [])).toBeNull();
  });

  it("counts those of the message shown", () => {
    const reply = { id: "r", author: { kind: "user" as const }, text: "x", at: "" };
    expect(shownCount({ images: [image(1)] })).toBe(1);
    expect(shownCount({ images: [image(1)], replies: [reply] })).toBe(0);
    expect(shownCount({ replies: [{ ...reply, images: [image(1), image(2)] }] })).toBe(2);
    expect(countLabel(1)).toBe("1 screenshot");
    expect(countLabel(2)).toBe("2 screenshots");
  });
});
