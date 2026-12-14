import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { resolveMessageLink } from "../messageLinks";
import type { MessageLinks } from "../messageLinksContext";

vi.stubGlobal("window", {});
const { default: MessageText } = await import("./MessageText");
const { MessageLinksContext } = await import("../messageLinksContext");

const html = (text: string) => renderToStaticMarkup(<MessageText text={text} />);

const IDS = new Map([["docs/a.md", "a"]]);
const LINKS: MessageLinks = {
  idsByLocation: IDS,
  resolve: (href) => resolveMessageLink(href, IDS, "/work"),
  onOpenDocument: () => undefined,
};
const linked = (text: string) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <MessageLinksContext.Provider value={LINKS}>
        <MessageText text={text} />
      </MessageLinksContext.Provider>
    </MemoryRouter>,
  );

const UNSAFE =
  '[docs](https://example.com) ![chart](https://example.com/a.png) <img src=x onerror="alert(1)"> <script>x()</script> <a href="docs/a.md">raw</a>';

describe("MessageText", () => {
  it("renders formatting", () => {
    const out = html("**Send** is `primary`.\n\n- one\n- two");
    expect(out).toContain("<strong>Send</strong>");
    expect(out).toContain("<code>primary</code>");
    expect(out).toContain("<li>one</li>");
  });

  it.each([
    ["without links to open", html],
    ["with them", linked],
  ])("never loads or runs anything, or opens a web page (%s)", (_name, render) => {
    const out = render(UNSAFE);
    expect(out).not.toMatch(/<a |href=|<img|<script|onerror/);
    expect(out).toContain('title="https://example.com"');
    expect(out).toContain("chart");
  });

  it("links to the workspace's documents", () => {
    expect(linked("[a](docs/a.md)")).toMatch(/<a [^>]*href="\/doc\/a"[^>]*>a<\/a>/);
    expect(linked("[a](docs/a.md#decisions)")).toContain('href="/doc/a#decisions"');
    expect(linked("`docs/a.md:4-8`")).toMatch(/<a [^>]*href="\/doc\/a"[^>]*><code>docs\/a\.md:4-8<\/code><\/a>/);
  });

  it("keeps code in a link's text part of that link", () => {
    expect(linked("[`docs/a.md:4`](docs/a.md)").match(/<a /g)).toHaveLength(1);
  });

  it("opens no other file, and no document without the app's links", () => {
    expect(linked("[b](docs/missing.md) [c](data.csv) [d](../docs/a.md) [e](#top)")).not.toContain("<a ");
    expect(html("[a](docs/a.md) `docs/a.md:4`")).not.toContain("<a ");
  });

  it("takes only a whole inline code span for a reference", () => {
    expect(linked("`see docs/a.md:4` docs/a.md:4\n\n```\ndocs/a.md:4\n```\n\n    docs/a.md:4")).not.toContain("<a ");
  });

  it("shows a reference to code as plain code until it's found", () => {
    expect(linked("`src/board.ts:41`")).toContain("<code>src/board.ts:41</code>");
    expect(linked("`src/board.ts:41`")).not.toMatch(/<a |<button/);
  });

  it("shows a heading as a bold line", () => {
    expect(html("# Done")).toContain("<p><strong>Done</strong></p>");
  });
});
