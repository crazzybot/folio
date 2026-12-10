---
name: draft
description: Write or revise Markdown documents for the user to review in Folio before anything is built (specs, ADRs, plans, notes), putting every open question and decision on the passage it's about as a note, then wait for their review. Also the first step of a change that's expensive to reverse (a stored or shared format, a public interface, a migration, a security boundary); for other changes to the product, use /folio:build
argument-hint: "[what to write]"
---

# Draft documents for review in Folio

The user reads and reviews this project's Markdown documents in Folio.
Write the documents they ask for, and instead of listing your open
questions in the conversation, put each one in Folio on the passage it's
about: the user answers it there, next to the text.

What to write: $ARGUMENTS

This is the decide-first way: documents first, accepted, then a plan,
then the code. It's for what the user asks to agree on first, and for a
change that's expensive to reverse: a format that's stored or shared, a
public interface or protocol, a migration, a security boundary. Other
changes to the product are built first with `/folio:build`, which writes
the specs as it goes.

1. Write or revise the documents with your own editing tools, in the
   project's own style and structure: read its CLAUDE.md (or AGENTS.md),
   and follow its templates, folders and status lines, or those of the
   framework it uses (spec-kit, OpenSpec…). Where something is undecided,
   write your best proposal in the text, so there's a passage to ask
   about. When you revise a spec that's `implemented`, set it back to
   `draft`: what it describes isn't built any more.

   When you start a new project, or the folder has no Markdown yet, write
   its first document (the `README.md` or the first spec) before anything
   else, scaffold included: Folio lists a folder only once it holds a
   document, so until then the user sees nothing happening.
2. Put every open point on its passage with `folio_add_notes`, one call
   per document:
   - `decision` when it's a choice: 2 to 4 short `options`, the one you
     propose first. The user picks one with a click.
   - `question` when it needs an answer in words.
   - `comment` for an assumption the user should know about, which needs
     no answer.

   Copy each `passage` exactly from the file: a phrase or a sentence,
   unique in the document. Keep notes to what the user must decide about
   the content; don't ask permission for actions there.
3. Tell the user in one or two lines what you wrote and how many notes you
   left, and that they can answer them in Folio. Then wait for their
   review as `/folio:review-loop` does, and record each answer in the
   document when it comes back.
4. After each round, read the status lines of the documents you wrote.
   While any is still a draft, only address the notes and wait again,
   however the user reviews: in one batch or note by note. When the last
   one becomes `accepted` (the user's decision, in a status change), the
   step is done: in your reply to that status change, name the next step
   once, such as "All 4 accepted. Next: a plan for them, `/folio:plan`."
   Leave out the documents the user rejected or deferred, and say which.
   Don't start the next step yourself: the user starts it, with a message
   from Folio or a request here.

Questions that come up later, while you implement what the documents
describe, go on the passage of the spec or plan they're about too, so the
documents keep every decision. `/folio:implement` works this way.

If `folio_add_notes` isn't available (an older Folio MCP server), ask your
questions in the conversation instead, each with the passage it's about.
