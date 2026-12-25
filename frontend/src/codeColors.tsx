/**
 * codeColors.tsx — A file's text as coloured code: highlight.js's result as
 * React elements, never as HTML, so a file's text is only ever text.
 * Loaded when the first file is shown (its languages aren't small).
 */

import type { RootContent } from "hast";
import { common, createLowlight } from "lowlight";
import React from "react";

const lowlight = createLowlight(common);

function elements(nodes: readonly RootContent[]): React.ReactNode[] {
  return nodes.map((node, i) => {
    if (node.type === "text") return node.value;
    if (node.type !== "element") return null;
    const classes = node.properties["className"];
    return (
      <span key={i} className={Array.isArray(classes) ? classes.join(" ") : undefined}>
        {elements(node.children)}
      </span>
    );
  });
}

/** `text` coloured as `language`, or null when highlight.js doesn't have it. */
export function colorCode(text: string, language: string): React.ReactNode[] | null {
  if (!lowlight.registered(language)) return null;
  return elements(lowlight.highlight(language, text).children);
}
