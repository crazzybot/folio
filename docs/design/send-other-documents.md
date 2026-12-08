# Notes left in other documents, in the Send dialog

Status: implemented (2026-12-04). Builds on [sending-notes.md](sending-notes.md) §3 and
[agent-questions.md](agent-questions.md).

The Send dialog sends what its entry point gave it: from the document
header, the open document's notes only. That fits one document reviewed
at a time. It fails the way people answer an agent: its questions are
spread over the spec, the ADRs and the plan, the user answers them one
document after another, saves each answer to send in one go, then clicks
**Send** in the header of the document they're on. Only that document's
answers go. The agent works on, and the user finds out later that the
rest were never sent.

The dialog should say when notes are waiting in other documents, and
take them in with one click.

## Decisions

| Question | Decision |
|---|---|
| When it shows | The dialog was opened for one document (its header, its row), and other documents have notes that would be ticked if they were in the list |
| What counts | Open notes, including saved answers to the agent's questions and document notes: what the dialog ticks by default. Not sent-before, private or unplaced ones |
| Which documents | With an agent Live on the open document: the documents under that agent's root, the ones its **Send** reaches, even when other agents are Live on other folders. Otherwise, every document in the workspace |
| What it does | A bar at the top of the list: "4 notes in 2 other documents aren't included" and **Include them**. The click adds those documents' groups, ticked, as if the dialog had been opened from the Marks view |
| Not a block | It informs, it doesn't ask: **Send** works without including them, and the bar can't be dismissed: it goes only when the notes are included |

## The bar

```
┌ Send review notes ─────────────────────────────── [List | Text] ┐
│ ⓘ 4 notes in 2 other documents aren't included   [Include them] │
│ ──────────────────────────────────────────────────────────────── │
│ ☑ Event store ADR                       docs/adr · 2 of 2        │
│   ☑ ▌"We will store events in Postgres, one table per…"          │
│        ✎ Postgres                                                │
│ ...                                                              │
│ ☑ Don't send these notes again     2 notes        [Copy] [Send]  │
└──────────────────────────────────────────────────────────────────┘
```

- **It stands out.** It's the first thing in the dialog, above the list,
  on a tint of the accent with an accent border and
  icon, and **Include them** is a filled button. It's the one moment the user can still catch the
  mistake, so it shouldn't read as a footnote.
- **Its text** names the count and the documents on hover (their titles,
  up to five, then "and 3 more"). "aren't included" rather than a
  warning: nothing is wrong yet.
- **Include them** adds the groups below the open document's, in tree
  order, ticked as the dialog ticks any open note. The title changes to
  "3 documents", the footer's count follows, and the bar goes. Unticking
  them again is the usual "not this time".
- **The Text tab** shows the same bar: the agent's text is what the list
  ticks.
- **Answers first.** When the notes left out include answers to the
  agent's questions, the text says so: "3 answers and 1 note in 2 other
  documents aren't included". An unanswered agent is the case that costs
  the user most.

## Elsewhere

- **The Marks view's Send** already takes what the view shows: no bar,
  unless its filter leaves out notes that would go (a later step, if
  needed).
- **`⇧⌘C` / `Ctrl+Shift+C`** copies without the dialog, and stays as it
  is: the open document's notes, with no word about other documents.
- **The header's Send button** keeps its count for the open document.

## Plan

One change, within this spec. The count needs no document's text: what
the dialog ticks comes from the marks alone (`sendGroups` in
`frontend/src/sending.ts`), so only **Include them** loads the other
documents, as the Marks view's Send does.

### Phase 1: what's left out

- [x] `othersToSend` in `frontend/src/sending.ts`: from the marks of every
  document, the open one's id, its location and the Live agents, the
  notes the dialog would tick in other documents
  ([Decisions](#decisions)): `{ answers, notes, docs }`. Documents under
  the root of the agents Live on the open document (`agentsFor`), or the
  whole workspace with none. An answer is an open note on the agent's own
  question or decision (`author.kind === "agent"`). Check: tests in
  `sending.test.ts` for answers and notes counted apart; sent, private
  and resolved notes left out; the root kept with two agents on two
  folders; the workspace with no agent.
- [x] The bar's text, as a function beside it: "4 notes in 2 other
  documents aren't included", answers first ("3 answers and 1 note…"),
  and the titles for the hover, five then "and 3 more"
  ([The bar](#the-bar)). Check: tests for one and many, answers only,
  notes only, both.

### Phase 2: the dialog

- [x] `App.tsx`: the `sending` state says where the dialog came from
  (the document, or the Marks view). From the document, compute
  `othersToSend` and pass it to `SendNotesDialog` with an
  `onIncludeOthers` that loads the other documents' sources
  (`fetchDocumentContent`, as `showReviewNotes` does) and adds them to
  `sending.docs` with their notes, the title becoming "3 documents".
- [x] `SendNotesDialog.tsx` and its CSS module: the bar above the list, in
  both tabs, on a tint of the accent with an accent border and icon, the
  text, the titles on hover, and a filled **Include them** button. It
  goes once they're included; it can't be dismissed. The groups added are
  ticked as open notes always are. Check: `npm run lint && npx tsc
  --noEmit && npm test` in `frontend`.
- [x] Try it in the dev app (`verify-desktop`): answer questions in two
  documents, open **Send** from one's header, see the bar, include the
  others and send. Screenshot the dialog, in light and dark.

### Phase 3: the docs

- [x] `docs-site/guide/review-loop.md`: a bullet on the bar under the
  Send dialog's description. A bullet under `## [Unreleased]` in
  `CHANGELOG.md`. Check: `npm run build` in `docs-site`.
- [x] Set this spec's status to `implemented`.

## After this: replies on a done status change were dropped

Found while reviewing this spec; fixed in its own pull request after it.

- **What happens.** The user replies to the agent on a document note that
  has no comment and whose status change is done (the status already
  says it), then sends. The round is recorded and marked picked, but
  `folio_wait_for_review` returns nothing, so the reply never reaches the
  agent. The background wait (`folio-mcp wait`) wakes on the round, and
  the agent fetches nothing.
- **Why.** `sendableNote` (`packages/core/src/reviewNotes.ts`) drops a
  document note whose `text` is null and whose `requestedStatus` is done,
  without looking at its replies. `sentAfter` (`packages/mcp/src/folio.ts`)
  then has no note to give, and still marks the round picked.
- **The fix.** A note with a user reply newer than the agent's last one is
  sendable even when the comment is empty and the request done: the
  agent gets the thread, without the request. Test it in core
  (`sendableNote`), in the MCP server (a round with only such a note
  returns it) and in the frontend's Send dialog, which uses the same
  function.
- **What else it took.** `formatReviewNotes` printed a document note's
  replies only under its comment, so a thread with no comment was left
  out even once sent; it now prints the thread on its own. The Send
  dialog lists such a note as **Note on this document** with its replies.
