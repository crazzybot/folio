# Task progress: n of m on documents with task lists

Status: implemented (2026-11-30).
Builds on [frontmatter-metadata.md](frontmatter-metadata.md) (what the
scanner reads from a document, and the list rows) and
[agent-questions.md](agent-questions.md) (the counts already on a row).

Plans and task files track their work as GitHub task lists (`- [ ]` and
`- [x]`). When an agent implements a plan (`/folio:implement`), it ticks
each task in the file as it's done. Folio already renders the checkboxes,
but to see how far the work has got the user has to open the plan and
scroll it. This design shows the count, "3 of 8", on the document itself,
and keeps it current as the file changes.

Folio stays read-only: it counts the tasks, and never ticks or unticks one.
The checkboxes in the rendered document stay disabled.

## Decisions

| Question | Decision |
|---|---|
| What counts as a task | A GitHub task list item: a list item (`-`, `*`, `+` or `1.`) whose text starts with `[ ]`, `[x]` or `[X]`. Nested items count on their own |
| What doesn't | Task syntax in fenced code, indented code, front matter or HTML comments |
| Where it's read | By the scanner, with the rest of the document's metadata (`meta.tasks`: `{ done, total }`), left out when the document has no tasks; and per heading, for the outline |
| Where it shows | The document's header, beside the status; the list row's hover card; the outline, on headings with tasks under them. Not on the list row: the status glyph already tells a plan in progress from a done one |
| Clicking the header's count | Opens a menu of the tasks (box, first words, under their headings); choosing one scrolls to it. Focus starts on the first open task |
| Live | Yes: the workspace watcher already rescans a changed document, and the count comes with the scan |
| A document with every task done | The count shows as done ("8 of 8", in the done colour); the document's status doesn't change, and Folio doesn't suggest one: the user or the agent marks the plan implemented |

## 1. Counting

The scanner reads the top of each file (the first 256 KB) for its title,
headings and status. It counts the tasks in the same pass, with the same
rules for fences and front matter as the headings (`headings.ts`). A plan
longer than that is counted in its first 256 KB only; plans are far
shorter.

The count follows what the renderer shows as a checkbox (remark-gfm): a
line the reader sees as a task counts, and nothing else. A test checks the
two agree on the fixture documents.

`tests/fixtures/expected-scan.json` gains `tasks` on the fixtures that have
task lists. Document IDs don't change.

## 2. Showing it

**Header.** Beside the status: a small progress ring and "3 of 8 tasks".
It's part of what makes the header stay pinned (`DocumentHeader.tsx`), so
the count stays in sight while the agent works down the plan. Clicking it
opens a menu of the tasks, read from the rendered checkboxes
(`taskList.ts`): each with its box and the start of its text on one line,
nested tasks indented, under the heading of their section. Choosing one
scrolls to it. Focus starts on the first open task, the one the agent is on
or will take next, so `Return` goes there. With every task done the count
is in the done colour, and still opens the menu.

**Pinned bar.** When the header's details have nothing the bar's line
doesn't (no note, news, people, tags or front matter the strip doesn't
show), the bar is the header's properties strip itself, at its size, with
no toggle (`hasPinnedDetails` in `DocumentHeader.tsx`). Otherwise the line
is a summary with a toggle, and its status and note icon open the note on
the document, as the header's status does.

**Hover card.** A line under the status: "3 of 8 tasks done".

**Outline.** Plans are often split into phases under headings. A heading
with tasks under it, its subsections' included, shows its own count at the
end of its outline entry: "Phase 2 · 3 of 5". The scanner records it on
the heading (`tasks` on `Heading`), so the outline needs no second pass.

**Not on the list row.** A row already carries the unread dot, the git
letter, the bookmark, the agent's questions (`?2`) and the highlights
count. The status glyph tells a plan in progress from a done one, so the
row gets no count of its own.

## 3. Live updates

The watcher (`packages/core/src/watcher.ts`) sends `workspace:changed` when a
Markdown file changes, and the page rescans. The new count comes with the
scan, so the ring fills as the agent ticks a task, with no work of its own.
The open document re-renders as it does today, its checkboxes included.

## Not doing

- Ticking tasks from Folio. That would write to the user's documents.
- A filter for documents with open tasks: later, if the status filter
  isn't enough.
