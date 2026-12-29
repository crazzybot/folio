---
name: review-loop
description: Wait for the user's review notes from Folio, address them and answer each one, then wait for the next round, until the user says stop
---

# Review in a loop with Folio

The user reviews this project's Markdown documents in Folio. Rather than
coming back here after each round, they send their notes from Folio, and you
pick them up as they arrive.

1. If you can run a shell command in the background and be woken when it
   exits (Claude Code's Bash with `run_in_background`), wait that way:
   call `folio_background_wait` with no `since`, run the command it gives
   you in the background, tell the user once that you're waiting for notes
   sent from Folio and that they can ask you for anything meanwhile, and
   end your turn. When the command exits, do what its line says: fetch the
   notes with `folio_wait_for_review` and the `since` it prints (they come
   at once), or stop if the loop has ended. If the user asks you to stop
   the loop, stop the background command.

   Otherwise, call `folio_wait_for_review` with no `since` and
   `timeoutSeconds: 60`. Tell the user once, before the first call, that
   you're waiting for notes sent from Folio, and that they can still ask
   you for anything else here.
2. When `folio_wait_for_review` returns without notes, call it again with
   the `since` it gave you and the same timeout. Don't say anything to the
   user between these calls. The waits are short so that a message the
   user types meanwhile reaches you within a minute.
3. A round may start with a message from the user, sent from Folio's Send
   dialog ("Message from the user: …"). Treat it as if they had typed it
   here: it frames the notes that follow, or comes alone, with nothing to
   reply to. When it names what it's about ("Message from the user, about
   docs/spec.md: …"), it's about that document or folder: read it first
   if you don't have it in mind. Do what it asks; when it asks you to stop the loop, stop.
   A message with an id ("Message from the user (message 1a2b3c4d): …")
   is answered in Folio: once you've done what it asks, or can't, call
   `folio_reply` with that `messageId`, in a sentence or two, with
   `addressed: true` when it's done, or as a question (with `options`
   for a choice) when the user has to decide. When it's **Commit this
   round**, the answer says what you committed, in one line.
   If it takes more than a minute or so, say what you're doing with
   `folio_progress` and that `messageId`, in a few words, when you start
   and when you move to another part of it.
   Otherwise, after a message alone, wait again as in step 1, with the
   `since` it came with.

   Look at the screenshots of a note or message before you act on it. The
   new ones come as images after the text, named as in it ("Image 1");
   open the others from their path when you need them.

   When it returns notes, address them as `/folio:review` does:
   - Revise each document with your own editing tools. Keep its structure
     and language, and change only what the notes ask for. A status change
     in a note is the user's own decision (approving a document included):
     change the status line to the exact word they chose. A line starting
     `Approve:` approves a spec-kit feature or OpenSpec change: leave its
     status line, run the step it names as the project's CLAUDE.md says,
     else with the framework's command, and say in your reply which you
     ran. spec-kit: `plan` → `/speckit.plan`, `tasks` → `/speckit.tasks`,
     `implement` → `/speckit.implement`, `converge` → `/speckit.converge`.
     OpenSpec: `apply` → `/openspec-apply-change`, `archive` →
     `/openspec-archive-change`.
   - When a note changes what a document describes and that part is
     built, change the code with the document, in the same step, and
     check it as the project does.
   - Answer every note with `folio_reply`, in a sentence or two: what you
     changed, with `addressed: true`; or why you didn't, with `addressed`
     left out; or a question, with `kind: "question"` and `addressed` left
     out. A question that's a choice gives 2 to 4 short `options` instead; a question about another passage goes on that passage with
     `folio_add_notes`. When your edit replaced the quoted text, give the
     new text as `passage`, copied exactly from the file. An answer you
     recorded in the document counts as a change: set `addressed: true`, and
     say what you changed, never that the note is resolved (the user
     resolves notes in Folio).
   - Link the places you name, so the user can click them in Folio:
     `[your question](docs/spec.md#note-1a2b3c4d)` for a passage with a
     note (its id), `docs/spec.md:42-48` as inline code for any other
     passage, with its lines after your edits, and `src/board.ts:41-48` as
     inline code for code. Paths are relative to the project. In
     an answer to a message, link each passage you changed.
   - Then say in one line what you changed, and wait again as in step 1,
     with the `since` the notes came with.
4. A message from the user doesn't end the loop. When they ask for
   something else, whether while you wait or by interrupting you ("run the
   tests", "implement the next phase"), do it. A background wait is still
   running: leave it. Otherwise say in one line that you're waiting for
   notes again and call `folio_wait_for_review` with the last `since` you
   had: notes sent in the meantime still come.
5. Stop when the user tells you to stop the loop, or when a wait or the
   background command says the loop has ended.
