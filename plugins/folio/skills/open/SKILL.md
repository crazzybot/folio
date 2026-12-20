---
name: open
description: Open this project in Folio for the user to read and review its documents, in the Folio app or a browser tab, then wait for the notes they send
argument-hint: "[--browser]"
---

# Open the project in Folio

The user wants to read and review this project's documents in Folio, and
send you their notes from there.

Arguments: $ARGUMENTS

1. Call `folio_open`. Pass `browser: true` if the arguments above include
   `--browser`. It opens the project in the Folio app when it's installed,
   else in a browser tab, and says which. When no browser could be
   opened, it gives a link: show it to the user.
2. Then start the review loop as `/folio:review-loop` does: call
   `folio_background_wait`, run its command in the background, tell the
   user in one line where Folio opened and that you're waiting for the
   notes they send, and end your turn. Without background commands, call
   `folio_wait_for_review` instead.
