/**
 * color.ts — Colours written as values in a document: parsing, the other
 * forms of the same colour, and contrast (docs/design/smart-values.md).
 *
 * Parsing is strict: the whole string must be one colour, so `#ffd27a`
 * matches and `#ffd27a is the beam` doesn't. Everything is reduced to
 * numbers, and the CSS used to draw a colour is written from those numbers
 * (`toCss`), never copied from the document, so a crafted value can't
 * inject CSS.
 */

/** A colour in sRGB: channels 0–255 (not rounded), alpha 0–1. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface ParsedColor extends Rgba {
  /** False when the value (oklch, oklab) lies outside sRGB and was clipped to it. */
  inGamut: boolean;
}

// CSS named colours (CSS Color 4), without `transparent` and `currentcolor`,
// which aren't colours a reader needs to see
const NAMED = Object.fromEntries(
  (
    "aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 " +
    "black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 " +
    "chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff " +
    "darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 " +
    "darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 " +
    "darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f " +
    "darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 " +
    "dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc " +
    "ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 " +
    "honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa " +
    "lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff " +
    "lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 " +
    "lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 " +
    "lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 " +
    "mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 " +
    "mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 " +
    "midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 " +
    "oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa " +
    "palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f " +
    "pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f " +
    "royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee " +
    "sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa " +
    "springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 " +
    "violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32"
  )
    .split(" ")
    .map((pair) => pair.split(":") as [string, string]),
);

const HEX = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
// name( arguments ), the arguments checked one by one below
const FUNCTION = /^(rgba?|hsla?|oklch|oklab)\(\s*([^()]*?)\s*\)$/i;
const NUMBER = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?`;
const COMPONENT = new RegExp(String.raw`^(${NUMBER})(%|deg)?$`, "i");

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

interface Component {
  value: number;
  unit: "" | "%" | "deg";
}

function component(text: string): Component | null {
  const match = COMPONENT.exec(text);
  if (match?.[1] === undefined) return null;
  const unit = (match[2] ?? "").toLowerCase() as Component["unit"];
  return { value: Number(match[1]), unit };
}

/**
 * The arguments of a colour function: three components and an optional
 * alpha, in the modern form (`11 22 34 / 50%`) or the legacy one
 * (`11, 22, 34, 0.5`). Null when there aren't exactly three (plus alpha).
 */
function argumentsOf(text: string): { parts: Component[]; alpha: number } | null {
  let main = text;
  let alphaText: string | null = null;
  if (text.includes(",")) {
    const pieces = text.split(",").map((p) => p.trim());
    if (pieces.length !== 3 && pieces.length !== 4) return null;
    main = pieces.slice(0, 3).join(" ");
    alphaText = pieces[3] ?? null;
    if (pieces.slice(0, 3).some((p) => p === "" || /\s/.test(p))) return null;
  } else if (text.includes("/")) {
    const [before, after, ...rest] = text.split("/");
    if (rest.length > 0 || before === undefined || after === undefined) return null;
    main = before.trim();
    alphaText = after.trim();
  }
  const parts = main.split(/\s+/).map(component);
  if (parts.length !== 3 || parts.some((p) => p === null)) return null;
  let alpha = 1;
  if (alphaText !== null) {
    const a = component(alphaText);
    if (a === null || a.unit === "deg") return null;
    alpha = clamp(a.unit === "%" ? a.value / 100 : a.value, 0, 1);
  }
  return { parts: parts as Component[], alpha };
}

// sRGB transfer functions, on channels 0–1
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** OKLab (Björn Ottosson's matrices) to sRGB 0–255, with whether it fitted. */
function fromOklab(l: number, a: number, b: number, alpha: number): ParsedColor {
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const [lc, mc, sc] = [l_ ** 3, m_ ** 3, s_ ** 3];
  const linear = [
    4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
    -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
    -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc,
  ];
  const srgb = linear.map(fromLinear);
  // A little slack, so values that round-trip from sRGB count as inside it
  const inGamut = srgb.every((c) => c >= -0.0005 && c <= 1.0005);
  const [r = 0, g = 0, bl = 0] = srgb.map((c) => clamp(c, 0, 1) * 255);
  return { r, g, b: bl, a: alpha, inGamut };
}

function toOklab({ r, g, b }: Rgba): { l: number; a: number; b: number } {
  const [lr, lg, lb] = [r, g, b].map((c) => toLinear(c / 255)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

function fromHsl(h: number, s: number, l: number, alpha: number): ParsedColor {
  const hue = ((h % 360) + 360) % 360;
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255, a: alpha, inGamut: true };
}

/** A hue in degrees: a bare number or `deg`; not a percentage. */
function hue(part: Component): number | null {
  return part.unit === "%" ? null : part.value;
}

function parseFunction(name: string, args: string): ParsedColor | null {
  const parsed = argumentsOf(args);
  if (parsed === null) return null;
  const { parts, alpha } = parsed;
  const [p0, p1, p2] = parts as [Component, Component, Component];
  switch (name) {
    case "rgb":
    case "rgba": {
      if (parts.some((p) => p.unit === "deg")) return null;
      const channel = (p: Component) => clamp(p.unit === "%" ? (p.value / 100) * 255 : p.value, 0, 255);
      return { r: channel(p0), g: channel(p1), b: channel(p2), a: alpha, inGamut: true };
    }
    case "hsl":
    case "hsla": {
      const h = hue(p0);
      if (h === null || p1.unit === "deg" || p2.unit === "deg") return null;
      return fromHsl(h, clamp(p1.value / 100, 0, 1), clamp(p2.value / 100, 0, 1), alpha);
    }
    case "oklch": {
      const h = hue(p2);
      if (h === null || p0.unit === "deg" || p1.unit === "deg") return null;
      const l = clamp(p0.unit === "%" ? p0.value / 100 : p0.value, 0, 1);
      const c = Math.max(0, p1.unit === "%" ? (p1.value / 100) * 0.4 : p1.value);
      const radians = (h * Math.PI) / 180;
      return fromOklab(l, c * Math.cos(radians), c * Math.sin(radians), alpha);
    }
    case "oklab": {
      if (parts.some((p) => p.unit === "deg")) return null;
      const l = clamp(p0.unit === "%" ? p0.value / 100 : p0.value, 0, 1);
      const ab = (p: Component) => (p.unit === "%" ? (p.value / 100) * 0.4 : p.value);
      return fromOklab(l, ab(p1), ab(p2), alpha);
    }
    default:
      return null;
  }
}

/** The colour `text` is, all of it, or null. */
export function parseColor(text: string): ParsedColor | null {
  const value = text.trim();
  if (value !== text || value === "") return null;
  const hex = HEX.exec(value)?.[1];
  // `#226` in code is far more often an issue or PR than a colour; the greys
  // `#000` to `#999` are kept, as they're common and few issues look like them
  if (hex !== undefined && hex.length <= 4 && /^\d+$/.test(hex) && !/^(\d)\1+$/.test(hex)) return null;
  if (hex !== undefined) {
    const digits = hex.length <= 4 ? [...hex].map((d) => d + d).join("") : hex;
    const byte = (i: number) => parseInt(digits.slice(i * 2, i * 2 + 2), 16);
    return { r: byte(0), g: byte(1), b: byte(2), a: digits.length === 8 ? byte(3) / 255 : 1, inGamut: true };
  }
  const named = NAMED[value.toLowerCase()];
  if (named !== undefined) return parseColor(`#${named}`);
  const fn = FUNCTION.exec(value);
  if (fn?.[1] === undefined || fn[2] === undefined) return null;
  return parseFunction(fn[1].toLowerCase(), fn[2]);
}

// ---------------------------------------------------------------------------
// Other forms
// ---------------------------------------------------------------------------

/** A number with at most `digits` decimals, without trailing zeros. */
function round(value: number, digits: number): string {
  const text = value.toFixed(digits);
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

const alphaSuffix = (a: number) => (a < 1 ? ` / ${round(a, 3)}` : "");
const byte = (c: number) => Math.round(clamp(c, 0, 255));

export function toHex(color: Rgba): string {
  const parts = [color.r, color.g, color.b, ...(color.a < 1 ? [color.a * 255] : [])];
  return "#" + parts.map((c) => byte(c).toString(16).padStart(2, "0")).join("");
}

export function toRgb(color: Rgba): string {
  return `rgb(${byte(color.r)} ${byte(color.g)} ${byte(color.b)}${alphaSuffix(color.a)})`;
}

export function toHsl(color: Rgba): string {
  const [r, g, b] = [color.r, color.g, color.b].map((c) => clamp(c, 0, 255) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return `hsl(${round(h, 1)} ${round(s * 100, 1)}% ${round(l * 100, 1)}%${alphaSuffix(color.a)})`;
}

export function toOklch(color: Rgba): string {
  const { l, a, b } = toOklab(color);
  const c = Math.hypot(a, b);
  // Hue means nothing for a grey; CSS writes it as 0 then
  const h = c < 0.0002 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return `oklch(${round(l, 3)} ${round(c, 3)} ${round(h, 1)}${alphaSuffix(color.a)})`;
}

/** The CSS that draws the colour, written from its numbers. */
export function toCss(color: Rgba): string {
  return toRgb(color);
}

// ---------------------------------------------------------------------------
// Contrast
// ---------------------------------------------------------------------------

/** `top` drawn over the opaque colour `bottom`. */
export function composite(top: Rgba, bottom: Rgba): Rgba {
  const mix = (t: number, b: number) => t * top.a + b * (1 - top.a);
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a: 1 };
}

function luminance({ r, g, b }: Rgba): number {
  const [lr, lg, lb] = [r, g, b].map((c) => toLinear(clamp(c, 0, 255) / 255)) as [number, number, number];
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

/** WCAG 2 contrast ratio of two opaque colours, 1–21. */
export function contrastRatio(one: Rgba, other: Rgba): number {
  const [hi, lo] = [luminance(one), luminance(other)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The WCAG level a ratio meets for normal text. */
export function contrastLevel(ratio: number): "AAA" | "AA" | "AA large" | "fails" {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  if (ratio >= 3) return "AA large";
  return "fails";
}
