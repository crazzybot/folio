# Handoffs: from a message or a document to the passage, and to the editor

Status: implemented (2026-12-13).
Builds on [agent-integration.md](agent-integration.md) (messages),
[request-answers.md](request-answers.md) (**Messages**) and
[review-notes.md](review-notes.md) (note ids, source lines).

An agent's answer names places: "I changed the decision in
`docs/marks.md`", "see `src/board.ts:41`". The reader had to find each by
hand. Here a message's links go to the passage in Folio, and to the code's
line in the editor. Specs name files the same way, so paths in documents
are links too.

## Decisions

| Question | Decision |
|---|---|
| Which links in messages open | Links to the workspace's documents, in Folio, and code references to files of the workspace, in the editor. On a click only. Web links and links to other files still open nothing, and don't look like links that do: a message is untrusted, and an address in it could be anything |
| The code behind them | `MarkdownLink.tsx`, the same component and resolver as links in documents, told to allow only documents |
| How a link names a passage | By its note's id when it has a note, which follows the text through edits; otherwise by lines, which are right until the document is edited |
| Paths in documents | Links too, with or without lines: specs mostly name files in inline code. The author wrote a path, not a command, and the file is checked as in messages |
| Links to source files in documents | Open in the editor. They used to be shown as unavailable, because the default app could run them; an editor only shows them. PDFs, data and media still open in their default app |
| Show the code in Folio | Not from a link: it opens in the editor. The **Files** tab shows files, read-only, since 2026-12-25 ([all-files.md](all-files.md)) |
| No editor (Windows and Linux without the setting) | The reference copies the file's path. The default app could run a script |
| VS Code and its forks | Their own command where Folio finds it, else their URL scheme (`vscode://file/…`): VS Code asks before it opens a file from a URL |

## Links in messages

In a note, a reply or an answer in **Messages**:

| Written as | A click |
|---|---|
| `[the design](docs/marks.md)` | Opens the document at its top |
| `[Decisions](docs/marks.md#decisions)` | Opens it at the heading |
| `[my question](docs/marks.md#note-58a2c8ed)` | Opens the note, with its thread; one whose passage is gone included. A deleted note: the document's top |
| `docs/marks.md:42-48`, as inline code or a link's address | Goes to the text on those lines and marks it for 3 seconds |
| `src/board.ts:41-48`, as inline code | Opens the file at the line in the editor |

- **Paths** are relative to the workspace, not to the document the note is
  on: that's how agents write them. A document's absolute path inside the
  workspace works too, since review notes give agents those
  (`resolveMessageLink` in `messageLinks.ts`).
- **Lines to text.** The lines' Markdown is looked for in the rendered text
  (`passageOnLines` in `sourceLines.ts`, over the core's `findPassage`):
  all of them together, else the first line that's there. A diagram or
  math isn't there as text, so Folio goes to the section's heading.
- **Back** returns to where the reader was, in the same document too.
- **A code reference** is an inline code span that is exactly `path:N` or
  `path:N-M`, with a relative path. Not text in a sentence, nor a code
  block. It stays plain code until the main process finds the file.
- **Checked in the main process.** The page sends the location as written.
  `fileInWorkspace` (`openPaths.ts`) takes only a regular file inside the
  workspace, with symlinks resolved, and checks again when it's opened.
- **Code in a link's text** is part of that link, not one of its own.
- **The live demo** opens links to its documents; code stays plain.
- **The plugin's skills** ask agents to write these links.

## Paths and links in documents

| Written as | A click |
|---|---|
| `docs/marks.md`, `docs/marks.md:42-48`, as inline code | Opens the document, at the lines |
| `src/board.ts`, `src/board.ts:41`, as inline code | Opens the file in the editor, at the line |
| `[board](../src/board.ts)`, with `#L41-L48` or `:41-48` too | The same |

- **What counts** (`documentInlinePath` in `messageLinks.ts`): a whole inline
  code span with a `/` or a `.`, without spaces. A message's needs its
  lines, as before.
- **Where it looks:** the workspace's root, then the document's folder.
  `./` and `../` start from the document's folder only. A Markdown link is
  relative to the document, as always.
- **Plain until found.** The main process says whether the file exists
  (`editor:find-code`), so `marks.byDoc` stays plain code.
- **The text doesn't change.** Highlights are anchored in the rendered
  text, which leaves buttons out, so a path stays one `<code>` element that
  gains a link's role (`CodeReference.tsx`). Selecting text in it doesn't
  open it.
- **An icon when it leaves Folio.** A path or link that opens in the editor
  ends with the icon external links have, in messages too; one that opens
  in Folio has none. The icon has no text, so highlights don't see it.
  Without an editor there's no icon: a click copies the path.

## The editor at a line

**Open in Editor** opens the document at the heading of the section being
read. Its line comes from the source by the heading's id
(`lineOfHeading`); without one, the file opens as before. The File menu's
item goes through the page, which knows the section.

`editorCommand.ts` decides how each editor is asked:

| Editor | With a line |
|---|---|
| VS Code, Insiders, Cursor, Windsurf, VSCodium | `-g path:line` with the command inside the app (macOS) or the one set (Linux); their URL scheme on Windows, and on macOS when the command isn't there |
| Zed, Sublime Text | `path:line` |
| BBEdit | `+line path` |
| JetBrains IDEs | `--line n path` |
| Any other, or the default app | The file alone |

**No shell.** A path is an argument of its own, or encoded in a URL. On
Windows, an editor command that is a script (`idea.cmd`) runs only in a
shell, where a path's `&` or `%` could mean something else. Folio doesn't
run it, and asks for the editor's `.exe` instead.
