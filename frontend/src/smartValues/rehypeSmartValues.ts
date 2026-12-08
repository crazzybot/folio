/**
 * rehypeSmartValues.ts — rehype plugin that marks inline code holding a
 * value Folio can read (a colour, for now) with `data-value-kind`. It runs
 * after sanitizing, adds that one attribute and nothing else: the code's
 * text is untouched, and the decoration is drawn by the `code` component
 * (SmartValue.tsx). Code blocks (`pre > code`) are left alone.
 */
import { recognize } from "./registry";

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

export default function rehypeSmartValues() {
  return (tree: HastNode): void => {
    const walk = (node: HastNode) => {
      if (node.type !== "element" && node.type !== "root") return;
      // Code blocks, and whatever raw HTML put inside a <pre>
      if (node.tagName === "pre") return;
      if (node.tagName === "code") {
        // One text child: what Markdown makes of `…`; raw HTML may nest markup
        const [only, ...rest] = node.children ?? [];
        if (rest.length === 0 && only?.type === "text" && only.value !== undefined) {
          const kind = recognize(only.value);
          if (kind !== null) (node.properties ??= {})["dataValueKind"] = kind;
        }
        return;
      }
      node.children?.forEach(walk);
    };
    walk(tree);
  };
}
