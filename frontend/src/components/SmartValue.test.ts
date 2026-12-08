// @vitest-environment jsdom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { afterEach, describe, expect, it } from "vitest";
import { findMatches } from "../searchHighlight";
import rehypeSmartValues from "../smartValues/rehypeSmartValues";
import { buildTextModel } from "../textModel";
import MarkdownCode from "./SmartValue";

const DOC = "| Token | Value |\n|---|---|\n| Beam | `#ffd27a` |\n| Deck | `rgb(11 22 34 / 50%)` |\n\nRun `npm test` on `#0b1622`.";

afterEach(() => {
  document.body.innerHTML = "";
});

/** `DOC` rendered as the viewer renders it, with or without smart values. */
function render(smartValues: boolean): HTMLElement {
  const article = document.createElement("article");
  document.body.append(article);
  flushSync(() => {
    createRoot(article).render(
      createElement(ReactMarkdown, {
        remarkPlugins: [remarkGfm],
        rehypePlugins: smartValues ? [rehypeSmartValues] : [],
        components: { code: MarkdownCode },
        children: DOC,
      }),
    );
  });
  return article;
}

describe("colour values", () => {
  it("get a chip, out of the text and hidden from screen readers", () => {
    const chips = render(true).querySelectorAll("code > span[data-marks-skip]");
    expect(chips).toHaveLength(3);
    for (const chip of chips) expect(chip.getAttribute("aria-hidden")).toBe("true");
    // Drawn from the parsed numbers
    expect((chips[1] as HTMLElement).style.getPropertyValue("--value-color")).toBe("rgb(11 22 34 / 0.5)");
  });

  it("leave other code as it was", () => {
    const code = [...render(true).querySelectorAll("code")].find((c) => c.textContent === "npm test");
    expect(code?.children).toHaveLength(0);
    expect(code?.hasAttribute("tabindex")).toBe(false);
  });

  it("don't change the text highlights anchor to", () => {
    const off = buildTextModel(render(false)).text;
    document.body.innerHTML = "";
    const article = render(true);
    const model = buildTextModel(article);
    expect(model.text).toBe(off);
    // A highlight across a decorated value covers the same text
    const at = model.text.indexOf("Beam");
    expect(model.range(at, model.text.indexOf("Deck")).toString()).toContain("#ffd27a");
  });

  it("don't change what Find finds", () => {
    const off = findMatches(render(false), "#").length;
    document.body.innerHTML = "";
    expect(findMatches(render(true), "#").length).toBe(off);
    expect(off).toBe(2);
  });

  it("are focusable, named for what they are", () => {
    const code = render(true).querySelector("code[tabindex='0']");
    expect(code?.getAttribute("aria-label")).toBe("Colour #ffd27a");
  });
});
