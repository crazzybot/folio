import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { colorCode } from "./codeColors";

describe("colorCode", () => {
  it("colours known languages and leaves the rest", () => {
    expect(renderToStaticMarkup(<>{colorCode("const a = 1;", "ts")}</>)).toContain('<span class="hljs-keyword">const</span>');
    expect(colorCode("a", "nonsense")).toBeNull();
  });

  it("keeps markup in a file as text", () => {
    const text = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
    for (const language of ["html", "ts", "md"]) {
      const html = renderToStaticMarkup(<>{colorCode(text, language)}</>);
      expect(html).not.toMatch(/<(?!\/?span\b)/);
    }
  });
});
