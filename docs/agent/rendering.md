# Rendering

A document's Markdown to React: remark and rehype plugins, sanitizing,
links between documents, images, math, Mermaid, front matter and smart
values. Design docs: [frontmatter-metadata.md](../design/frontmatter-metadata.md),
[frontmatter-properties.md](../design/frontmatter-properties.md),
[smart-values.md](../design/smart-values.md),
[task-progress.md](../design/task-progress.md). Painting marks on the
rendered text is in [marks.md](marks.md).

## Files

| File | Names worth knowing |
|---|---|
| `frontend/src/components/MarkdownViewer.tsx` | `MarkdownViewer`, `buildRehypePlugins`, `baseRemarkPlugins`, `MarkdownLink`, `MarkdownImage`, `CodeBlock`, `findAnchorTarget`, `CLOBBER_PREFIX` |
| `frontend/src/links.ts` | `resolveLink`, `LinkTarget`, `resolveImageSrc`, `OPENABLE_EXTENSIONS` |
| `frontend/src/obsidian.ts` | `remarkObsidian`: wiki links and embeds |
| `frontend/src/headingIds.ts` | `rehypeHeadingIds` |
| `frontend/src/slug.ts` | `slugify` |
| `frontend/src/katexLoader.ts` | `mayContainMath`, `loadRehypeKatex` |
| `frontend/src/components/MermaidDiagram.tsx` | `MermaidDiagram`, `loadMermaid` |
| `frontend/src/smartValues/rehypeSmartValues.ts` | `rehypeSmartValues` |
| `packages/core/src/frontMatter.ts` | `frontMatterProperties`, `frontMatterFields` |
| `packages/core/src/metadata.ts` | `extractMeta`, `STATUS_LINE`, `statusChange` |
| `packages/core/src/headings.ts` | `splitFrontMatter`, `extractHeadings`, `countTasks`, `FENCE` |
| `desktop/src/main.ts` | `CONTENT_SECURITY_POLICY`, `handleAppRequest`, `WORKSPACE_FILES_PREFIX` |
| `desktop/src/images.ts` | `serveImage`, `IMAGE_CSP` |

Around them: `frontend/src/mathDollars.ts` (GitHub's rules for `$`),
`frontend/src/components/DiagramViewer.tsx` (a diagram full size),
`frontend/src/smartValues/registry.ts` (what counts as a value),
`frontend/src/status.ts` (statuses and their kinds),
`frontend/src/components/FrontMatterPanel.tsx` and
`desktop/src/files.ts` (`LINKED_FILE_EXTENSIONS`, the files a link may open).

## How data flows

```
documents:content (IPC) or the demo bundle
  → MarkdownViewer
      remark: remarkGfm, remarkFrontmatter (dropped), remarkMath, mathDollars, remarkObsidian
      rehype: rehypeRaw → rehypeSanitize(defaultSchema) → KaTeX (once loaded) → highlight
              → rehypeSmartValues → rehypeHeadingIds
      components: MarkdownLink (resolveLink), MarkdownImage (resolveImageSrc),
                  CodeBlock (Mermaid for ```mermaid)
  → images: app://bundle/@workspace/<path> → handleAppRequest → serveImage
```

The header's status, tags and properties come from the same text, parsed
in the core (`extractMeta`, `frontMatterProperties`), not from the
rendered tree. The scanner uses the same functions for the document list.

## Rules

- **Sanitize before anything adds markup.** Only plugins that build markup
  from the text itself (KaTeX, highlighting, smart values, heading ids) run
  after `rehypeSanitize`. A plugin that copies attributes from the source
  goes before it. Don't extend `defaultSchema` without a reason in the PR.
- **Ids are prefixed.** The sanitizer adds `user-content-` to `id` and
  `name`, so a document can't clobber page globals. Anything that looks up
  an anchor goes through `findAnchorTarget`, which tries both.
- **Heading ids are GitHub's slugs**, numbered when repeated
  (`rehypeHeadingIds`, `slugify`). Links to headings, the outline, bookmarks
  and the sidebar's heading list all rely on them: change `slugify` and
  saved links break.
- **The workspace serves images only.** `serveImage` checks the type
  (`packages/core/src/imageTypes.ts`), the skipped folders and that the
  path stays inside the workspace, and sends its own `IMAGE_CSP`.
  `WORKSPACE_FILES_PREFIX` must match `desktop/src/preload.ts`.
- **KaTeX and Mermaid load on demand.** Keep them out of the main bundle:
  import them only through `katexLoader.ts` and `loadMermaid`.
- **Markup Folio adds to the article** (buttons, diagram chrome) carries
  `data-marks-skip`, or anchors after it shift (see [marks.md](marks.md)).

## Recipes

**A new remark or rehype plugin:**

1. The plugin in `frontend/src/`, with a test (remark plugins:
   `frontend/src/markdownPlugins.test.ts`).
2. Add it to `baseRemarkPlugins` or `buildRehypePlugins`, on the right side
   of the sanitizer (above).
3. If it adds visible text, mark it `data-marks-skip`.
4. If it adds markup the sanitizer would drop, it belongs after it, and
   builds that markup from text only.

**A new kind of link or file a link opens:** `resolveLink` and its
`LinkTarget` in `frontend/src/links.ts`, `MarkdownLink` in the viewer, and
for a new file type both `OPENABLE_EXTENSIONS` and `LINKED_FILE_EXTENSIONS`
in `desktop/src/files.ts`. The demo opens files from its bundle.

**A new front matter key shown in the header:** `extractMeta` in
`packages/core/src/metadata.ts` (with its tests), `DocumentMeta` in both
type files (see [marks.md](marks.md)'s trap on types), then the header.

## Traps

- **Openable files in two lists.** `OPENABLE_EXTENSIONS` (how a link looks)
  and `LINKED_FILE_EXTENSIONS` (what the main process opens) aren't shared.
- **`expected-scan.json` pins headings and titles.** A change to
  `extractHeadings` or `splitFrontMatter` changes the scanner's output: see
  [documents.md](documents.md).
- **The status line has its own parser** (`STATUS_LINE`), separate from
  front matter. A document can have both; front matter wins.
- **Mermaid renders after React.** Its SVG replaces a placeholder later and
  changes the article's height; code that measures the article watches it
  with a `ResizeObserver`. `buildTextModel` leaves diagrams out, so they
  can't be marked.
