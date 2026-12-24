---
name: review
description: Address the review notes the user left in Folio on the project's Markdown documents, then answer each note in Folio
argument-hint: "[paths…]"
---

# Address Folio review notes

The user reviewed Markdown documents in this project with Folio and left
notes on them: comments on quoted passages, and notes on whole documents.
Address them, and answer each one in Folio, where the user reads your
replies next to the passages.

Documents to review: $ARGUMENTS

1. Call `folio_get_review_notes`. If documents are named above, pass them as
   `paths`; otherwise leave `paths` out to get every document with notes
   not yet sent to you. If there are none, say so and stop.
   Look at a note's screenshots before you act on it: they show what the
   words are about. The new ones come as images after the notes, named as
   in the text ("Screenshot 1"); open the others from their path when you
   need them.
2. Revise each document to address its notes, with your own editing tools.
   Keep the document's structure and the language it's written in. Change
   only what the notes ask for. A status change in a note is the user's
   own decision (approving a document included): change the status line
   to the exact word they chose. A line starting `Approve:` approves a
   spec-kit feature or OpenSpec change: leave its status line, run the
   step it names as the project's CLAUDE.md says, else with the
   framework's command, and say in your reply which you ran. spec-kit:
   `plan` → `/speckit.plan`, `tasks` → `/speckit.tasks`, `implement` →
   `/speckit.implement`, `converge` → `/speckit.converge`. OpenSpec:
   `apply` → `/openspec-apply-change`, `archive` →
   `/openspec-archive-change`.

   When a note changes what a document describes and that part is built
   (a rule, a number, a behaviour), change the code with the document, in
   the same step, and check it as the project does: its tests, and a
   look at the result when it's visual. A document that describes what's
   not built yet changes alone.
3. Answer every note with `folio_reply`, in a sentence or two:
   - what you changed, with `addressed: true`; when your edit replaced the
     quoted text, also the text that now stands in its place as `passage`,
     copied exactly from the file;
   - or why you didn't change it, with `addressed` left out;
   - or a question, with `addressed` left out and `kind: "question"`, so
     Folio marks it as waiting on the user; the user answers it in Folio,
     and the note comes back in a later round. When the question is a
     choice, give 2 to 4 short `options` instead: the user picks one with a
     click.

   Link the places you name, so the user can click them in Folio:
   `[your question](docs/spec.md#note-1a2b3c4d)` for a passage with a
   note (its id), `docs/spec.md:42-48` as inline code for any other
   passage, with its lines after your edits, and `src/board.ts:41-48` as
   inline code for code. Paths are relative to the project.

   A question about another passage than the note's goes on that passage,
   with `folio_add_notes`, rather than in the conversation.

   A note that answers your question counts as addressed once you've
   recorded the answer in the document (a decision filled in, an open
   question closed). Say what you changed in the document ("Recorded in Open
   Questions: keyboard-only for v1"), never that the note is resolved: the
   user resolves notes in Folio. Don't leave a note unanswered, even when
   the passage it quotes is gone.
4. Finish with a short summary: the documents you changed, the notes you
   addressed, and the ones left open. Suggest the user review the changes
   in Folio, where they resolve or reopen each addressed note.
