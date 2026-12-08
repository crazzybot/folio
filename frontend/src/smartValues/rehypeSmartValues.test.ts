import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { describe, expect, it } from "vitest";
import rehypeSmartValues from "./rehypeSmartValues";
import { placeValueCard } from "./placement";

interface Node {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}

/** The value kind on each `code` element of `markdown`, in order ("" for none). */
function kinds(markdown: string): string[] {
  const processor = unified().use(remarkParse).use(remarkRehype).use(rehypeSmartValues);
  const tree = processor.runSync(processor.parse(markdown)) as Node;
  const found: string[] = [];
  const walk = (node: Node) => {
    if (node.tagName === "code") found.push(String(node.properties?.["dataValueKind"] ?? ""));
    node.children?.forEach(walk);
  };
  walk(tree);
  return found;
}

describe("rehypeSmartValues", () => {
  it("marks inline code that is a colour, all of it", () => {
    expect(kinds("Beam `#ffd27a`, deck `rgb(11 22 34)`, `npm test`.")).toEqual(["color", "color", ""]);
  });

  it("leaves code that only contains a colour", () => {
    expect(kinds("`#ffd27a is the beam`")).toEqual([""]);
  });

  it("leaves code blocks", () => {
    expect(kinds("```css\n#ffd27a\n```\n\n```\nred\n```")).toEqual(["", ""]);
  });

  it("finds colours in tables, lists and headings", () => {
    expect(kinds("| Token | Value |\n|---|---|\n| bg | `#0b1622` |\n\n- `teal`\n\n## `oklch(0.7 0.1 200)`")).toEqual([
      "color",
      "color",
      "color",
    ]);
  });

  it("doesn't take colours from prose", () => {
    expect(kinds("The colour #ffd27a and red.")).toEqual([]);
  });
});

describe("placeValueCard", () => {
  const card = { width: 260, height: 200 };
  const window = { width: 1000, height: 800 };

  it("goes under the value, at its left", () => {
    expect(placeValueCard({ left: 100, top: 100, bottom: 120 }, card, window)).toEqual({ left: 100, top: 124 });
  });

  it("goes above when there's no room below", () => {
    expect(placeValueCard({ left: 100, top: 700, bottom: 720 }, card, window)).toEqual({ left: 100, top: 496 });
  });

  it("stays inside the window", () => {
    expect(placeValueCard({ left: 900, top: 100, bottom: 120 }, card, window).left).toBe(732);
    expect(placeValueCard({ left: 100, top: 100, bottom: 120 }, { width: 260, height: 790 }, window).top).toBe(8);
  });
});
