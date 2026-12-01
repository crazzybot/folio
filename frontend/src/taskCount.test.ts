import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkFrontmatter from "remark-frontmatter";
import { describe, expect, it } from "vitest";
import { countTasks } from "../../packages/core/src/headings";

// The scanner counts tasks line by line (packages/core/src/headings.ts); the
// count has to match the checkboxes the viewer renders (task-progress.md)

// The fixture workspace's documents, by path (no Node types here: Vite reads them)
const FIXTURES = import.meta.glob<string>(["../../tests/fixtures/workspace/**/*.{md,markdown}", "!**/node_modules/**"], {
  query: "?raw",
  import: "default",
  eager: true,
});

interface Node {
  type: string;
  checked?: boolean | null;
  children?: Node[];
}

/** The checkboxes remark-gfm makes of `text`, as the viewer parses it. */
function rendered(text: string): { done: number; total: number } | null {
  const tree = unified().use(remarkParse).use(remarkGfm).use(remarkFrontmatter, ["yaml", "toml"]).parse(text) as Node;
  let done = 0;
  let total = 0;
  const walk = (node: Node) => {
    if (node.type === "listItem" && typeof node.checked === "boolean") {
      total++;
      if (node.checked) done++;
    }
    node.children?.forEach(walk);
  };
  walk(tree);
  return total === 0 ? null : { done, total };
}

describe("countTasks", () => {
  const files = Object.entries(FIXTURES).map(([file, text]) => [file.replace(/^.*\/workspace\//, ""), text] as const);

  it("finds the fixture documents", () => {
    expect(files.some(([, text]) => countTasks(text) !== null)).toBe(true);
  });

  it.each(files)("agrees with the renderer on %s", (_name, text) => {
    expect(countTasks(text)).toEqual(rendered(text));
  });

  it.each([
    "- [ ] a\n  - [x] b\n\n- c\n\n    - [ ] d\n",
    "> - [ ] quoted\n> - [x] too\n",
    "Para\n    - [ ] lazy line\n\n    - [ ] code\n",
    "- [ ]\n- [x]no space\n-[ ] no marker space\n",
    "<!--\n- [ ] hidden\n-->\n\n- [ ] shown\n",
    "1. [ ] one\n2) [X] two\n",
  ])("agrees with the renderer on %j", (text) => {
    expect(countTasks(text)).toEqual(rendered(text));
  });
});
