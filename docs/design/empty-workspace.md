# Starting in an empty workspace

Status: implemented (2026-12-09).

A new project starts as an empty folder. Opened in Folio, it showed an
empty Documents list and "Select a document to preview", with nothing to
select: the window looked broken, and nothing said what to do next. Asking
the agent to start the project worked, but Folio showed nothing until the
agent wrote a Markdown file, and the agent often scaffolded the code first.

## 1. The empty state

When the workspace has no documents (the list has loaded, without an
error), the document area says **No documents yet** and "Folio shows them
here as soon as they're written." `EmptyWorkspace.tsx`, passed to
`MarkdownViewer` as `emptyState`. A focused folder or a filter with no
match isn't this case: the Documents list already explains those.

## 2. Start with Claude Code

In the desktop app the empty state has a **Start with Claude Code**
section with two commands, each with a line saying what it does:

- `/folio:draft Create a new project: `: write the specs first, for the
  user to review before anything is built.
- `/folio:build Create a new project: `: build it, and write the specs as
  it goes.

Clicking a command's row copies it and shows the agent panel (it never
hides it, unlike the status bar's toggle); a copy icon on the row turns
into a tick once it's copied. The hint under the commands says to paste
the request in the panel and finish the sentence. Both are offered
because a new project can start either way: agreeing on documents
first, or seeing something run while the specs are written.

The page copies the request rather than typing it into the session: the
document page can show and hide the panel but never reach the session
(`desktop/src/agentPanel.ts`), and Folio never types into it. The
review loop's command reaches it as Claude Code's first prompt instead,
on **Start Review Loop** ([start-review-loop.md](start-review-loop.md)). If the clipboard
can't be written, the hint says what to type instead.

The live demo has no agent panel, and its workspace is never empty: the
empty state there has no button.

## 3. The first document comes first

`/folio:draft` and `/folio:build` (plugin 0.8.6) write a new project's
first document, the `README.md` or the first spec, before anything else,
scaffold included.
Folio lists a folder only once it holds a document, so the project shows
in Folio within seconds of the request.

## Not doing

- Folio writing a template or scaffold itself: the workspace is
  read-only, and the agent, or the framework's own tool, does it better.
- A shell in the agent panel. A command runs in the session after `!`
  (`! npm start`), as the user docs say.
