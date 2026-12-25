# The Files tab: the project around the documents

Status: implemented (2026-12-25).

A spec names folders and files: "the scanner in `packages/core`", "a new
route beside `api.ts`". Folio listed only Markdown, so the reader couldn't
see whether that structure exists, or what's around it, without leaving
for the editor. A **Files** tab beside **Documents** shows the workspace as
it is on disk, and opens its files to read.

It answers "what does this project look like?" and "what's in this file?".
It doesn't show what changed in the code: that's code review, in the
editor or the pull request.

## Decisions

| Question | Decision |
|---|---|
| Where | A third sidebar tab: **Documents**, **Files**, **Marks**. Considered: a menu on **Documents** that swaps the two lists. It hides that there's a second list, and changing takes two clicks |
| Writing | Never: no editing, renaming, moving or deleting |
| Markdown | Opens as the document it is, with its notes, outline and read marks |
| Code and text | Read-only, with line numbers, colours and Find |
| Other files | Images as pictures (an SVG too). The rest say what they are and offer what opens them. HTML is its source, never rendered |
| Skipped folders and scan depth | The document list's settings |
| Files git ignores | Listed, dimmed |
| Builds, caches, temporary files | Hidden (below) |
| Files that may hold secrets | Listed; the content is shown after a click on **Show**, so none appears by accident, on a shared screen for example |
| Links to code in documents and messages | Open in the editor, as before ([handoffs.md](handoffs.md)) |
| Notes on code | None |
| Searching the text of code | No: files are found by name. `⇧⌘F` / `Ctrl+Shift+F` goes to **Documents** |
| The live demo | Has only its documents, so no **Files** tab |

## The tabs

- **Documents** is the default; the last tab used is remembered. Focus on
  Folder narrows all three. The open file is selected in **Files**, and the
  folders it's in are opened.
- **Documents** and **Files** share their open folders
  (`frontend/src/openFolders.ts`): opening or closing one in either does it
  in both, so changing tabs keeps the reader's place. A row of
  **Documents** that merges folders (`api / v2`) is open when all of them
  are. Each list keeps its own search.
- Folders come first, then files, by name. Rows show file names, not
  titles. Documents keep their unread dot, highlights and agent news.
- The tabs are always words. In a sidebar too narrow for the unread count
  a dot takes its place, and on macOS the tabs move under the window's
  buttons (container queries, `SidebarTabs.module.css`).

## Listing

The document scan reads the start of every Markdown file. For every file
that would be slow, and names are enough. `packages/core/src/files.ts`
lists one folder at a time, when it's expanded, so a large repository opens
as fast as a small one. The scanner and document IDs don't change: a file
is named by its workspace-relative path.

Each path is checked: no `..`, and the real file, links resolved, inside
the workspace and outside skipped folders. Linked folders aren't listed.
Text is told from binary by a zero byte in the first 8 KB. Text over 1 MB
isn't shown, and over 200 KB isn't coloured.

**Temporary files** (`packages/core/src/fileTypes.ts`):

- Always hidden: more caches (`.turbo`, `.parcel-cache`, `.nyc_output`,
  `.eggs`), `.DS_Store`, `Thumbs.db`, `*.pyc`, `*.swp`, `*~`,
  `*.tsbuildinfo`.
- Hidden when git ignores them: `dist`, `build`, `out`, `target`,
  `coverage`, `tmp`, `temp`, `*.log`, `*.tmp`. Some projects keep sources
  or documentation in a folder named `build`, so the name isn't enough, and
  without git they're listed. They aren't skipped folders either: that
  would take their documents out of **Documents**.

What git ignores comes from `git check-ignore` (`ignoredNames` in
`packages/core/src/git.ts`).

## Routes and safety

`GET files`, `files/content` and `files/find`, in
`packages/mcp/src/serve/api.ts`.

- They need the workspace's token. A file's text never goes through
  `/w/<id>/@workspace/`, which serves images without one, as an `<img>`
  can't send it.
- Text goes as JSON and is drawn as text. Colours are highlight.js's
  result as React elements (`frontend/src/codeColors.tsx`), never as HTML.
  The CSP and the sanitizer didn't change.
- The server keeps back the text of a file that may hold secrets, by its
  name or its link's target (`mayHoldSecrets`), unless the request has
  `show=1`.
- On Windows and Linux a file isn't opened in the default app when no
  editor is set: it could be a script.

A file's address in the app is `/file?path=…`. As part of the path,
`board.ts` would look like one of the app's own files to what serves the
page.

## Changes on disk

The watcher tells `files:changed` for any file outside skipped folders, at
most twice a second, apart from `workspace:changed`: the document scan
isn't run for each file an agent writes. The page then reads the expanded
folders and the open file again, while they're shown.
