# Markdown support

## GitHub Flavored Markdown

Tables, task lists, strikethrough and syntax-highlighted fenced code blocks.
Code blocks have a copy button on hover.

## Front matter

YAML front matter isn't shown in the text. Folio reads these fields from it:

| Field | Used for |
|---|---|
| `title` | The document's name in the list |
| `status` | The status icon, filters and the line above the document |
| `tags` | Filters and the hover card |

<!-- TODO: the full list (date, decision makers, superseded by), with an example -->

To see all of it, click **Properties** at the end of the line above the
document (see [Reading](../guide/reading.md#front-matter)). TOML front matter
(`+++`) is shown as written there too.

## Wiki links and embeds

- `[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]` and `[[#Heading]]` links,
  resolved by file name anywhere in the workspace, nearest first.
- `![[image.png|300]]` image embeds.

## Math

KaTeX: `$E=mc^2$` inline, and `$$…$$` or ` ```math ` blocks. Inline math
follows GitHub's rules, so prices like "$5 and $10" stay text.

## Mermaid diagrams

` ```mermaid ` blocks are drawn in the current light or dark theme. A
diagram that sets its own colours (`rect rgb(…)`, `fill:`) or theme
(`%%{init: {"theme": …}}%%`) is drawn on a card of the background it was
written for, so its text stays readable in either theme. Hover a diagram
and click its expand button, or double-click it, to view it in the whole
window with zoom and pan ([keys](./shortcuts#diagrams-and-images-in-the-whole-window)).

## Heading links

Each heading has an anchor made from its text, as on GitHub, so
`[see Retries](#retries)` goes to the `## Retries` heading. Repeated
headings get numbered anchors: the second `## Added` is `#added-1`.

## Images and links

- Images from the workspace, relative to the document, and from the web.
  Hover an image and click its expand button, or double-click it, to view
  it in the whole window with zoom and pan, as for a diagram. Small images,
  such as badges, and images inside links don't open.
- Links to PDFs, data, office files, images and media, such as
  `[data](report.pdf)`, open in their app.
- Links to any other file in the workspace, such as
  `[board](../src/board.ts)`, open it in your editor (desktop), at the line
  for `board.ts#L41` or `board.ts:41`. Folio never runs a file. On Windows
  and Linux, choose the editor in **Settings** first; until then, a click
  copies the file's path.

## Paths in inline code

A path in inline code is a link when the file is in the workspace:

| Written as | A click |
|---|---|
| `` `docs/design.md` `` | Opens the document in Folio |
| `` `docs/design.md:42-48` `` | Opens it at those lines |
| `` `src/board.ts` `` | Opens the file in your editor (desktop) |
| `` `src/board.ts:41` `` | Opens it at the line, if your editor can |

Paths are looked up from the workspace's folder first, then from the
document's; `./` and `../` start from the document's folder. Paths with
spaces, and paths in code blocks, stay plain.

A small arrow icon after a path or link means it opens outside Folio: in
your editor, the browser or another app.
