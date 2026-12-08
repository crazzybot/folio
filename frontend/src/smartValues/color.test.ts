import { describe, expect, it } from "vitest";
import { composite, contrastLevel, contrastRatio, parseColor, toCss, toHex, toHsl, toOklch, toRgb } from "./color";

const rgb = (text: string) => {
  const c = parseColor(text);
  return c === null ? null : [Math.round(c.r), Math.round(c.g), Math.round(c.b), Number(c.a.toFixed(3))];
};

describe("parseColor", () => {
  it.each([
    ["#0b1622", [11, 22, 34, 1]],
    ["#FFF", [255, 255, 255, 1]],
    ["#333", [51, 51, 51, 1]],
    ["#f008", [255, 0, 0, 0.533]],
    ["#ffd27a80", [255, 210, 122, 0.502]],
    ["rgb(255, 0, 0)", [255, 0, 0, 1]],
    ["rgba(0,0,255,.5)", [0, 0, 255, 0.5]],
    ["rgb(100% 0% 0% / 50%)", [255, 0, 0, 0.5]],
    ["RGB(1 2 3)", [1, 2, 3, 1]],
    ["rgb(300 -4 2)", [255, 0, 2, 1]],
    ["hsl(120 100% 25%)", [0, 128, 0, 1]],
    ["hsla(0, 100%, 50%, 0.25)", [255, 0, 0, 0.25]],
    ["hsl(240deg 100% 50%)", [0, 0, 255, 1]],
    ["oklch(0.628 0.2577 29.23)", [255, 0, 0, 1]],
    ["oklch(100% 0 0)", [255, 255, 255, 1]],
    ["oklab(0 0 0 / 0.5)", [0, 0, 0, 0.5]],
    ["rebeccapurple", [102, 51, 153, 1]],
    ["Red", [255, 0, 0, 1]],
  ])("%s", (text, expected) => {
    expect(rgb(text)).toEqual(expected);
  });

  it.each([
    ["#ffd27a is the beam"],
    [" #fff"],
    ["#ffd27"],
    ["#gggggg"],
    ["#12"],
    // Digits only, three or four of them: an issue or PR number more likely than a colour
    // (repeated digits, the greys, are kept: above)
    ["#226"],
    ["#1234"],
    ["rgb(1 2)"],
    ["rgb(1, 2 3)"],
    ["rgb(1deg 2 3)"],
    ["rgb()"],
    ["hsl(10% 50% 50%)"],
    ["oklch(0.5 0.1 10%)"],
    ["transparent"],
    ["currentColor"],
    ["color"],
    ["var(--color-bg)"],
    [""],
  ])("not %j", (text) => {
    expect(parseColor(text)).toBeNull();
  });

  it("knows when an oklch colour lies outside sRGB", () => {
    expect(parseColor("oklch(0.628 0.2577 29.23)")?.inGamut).toBe(true);
    expect(parseColor("oklch(0.7 0.4 150)")?.inGamut).toBe(false);
  });
});

describe("other forms", () => {
  const navy = parseColor("#0b1622")!;
  const amber = parseColor("#ffd27a80")!;

  it("writes hex, with alpha only when there is one", () => {
    expect(toHex(navy)).toBe("#0b1622");
    expect(toHex(amber)).toBe("#ffd27a80");
    expect(toHex(parseColor("rgb(255 0 0)")!)).toBe("#ff0000");
  });

  it("writes rgb and hsl in the modern syntax", () => {
    expect(toRgb(navy)).toBe("rgb(11 22 34)");
    expect(toRgb(amber)).toBe("rgb(255 210 122 / 0.502)");
    expect(toHsl(parseColor("#008000")!)).toBe("hsl(120 100% 25.1%)");
    expect(toHsl(parseColor("#808080")!)).toBe("hsl(0 0% 50.2%)");
  });

  it("writes oklch", () => {
    expect(toOklch(parseColor("#ff0000")!)).toBe("oklch(0.628 0.258 29.2)");
    expect(toOklch(parseColor("#ffffff")!)).toBe("oklch(1 0 0)");
  });

  it("draws the colour from its numbers, never from the document's text", () => {
    expect(toCss(parseColor("RED")!)).toBe("rgb(255 0 0)");
  });
});

describe("contrast", () => {
  const black = parseColor("#000")!;
  const white = parseColor("#fff")!;

  it("is the WCAG ratio", () => {
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5);
    expect(contrastRatio(white, black)).toBeCloseTo(21, 5);
    expect(contrastRatio(parseColor("#767676")!, white)).toBeCloseTo(4.54, 2);
  });

  it("composites a see-through colour over the background first", () => {
    const half = composite(parseColor("rgb(0 0 0 / 0.5)")!, white);
    expect(Math.round(half.r)).toBe(128);
    expect(half.a).toBe(1);
  });

  it("names the level for normal text", () => {
    expect(contrastLevel(21)).toBe("AAA");
    expect(contrastLevel(4.5)).toBe("AA");
    expect(contrastLevel(3.2)).toBe("AA large");
    expect(contrastLevel(1.4)).toBe("fails");
  });
});
