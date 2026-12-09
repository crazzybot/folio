## Context

Retries live in the `deliveries` table; a row past its last attempt is
deleted by the cleanup job.

## Decisions

- **A table, not a second queue.** `dead_letters` keeps the event, the
  endpoint and the last response. Redelivery inserts a fresh delivery row,
  so the retry schedule starts over.
- **Per tenant.** The API lists and redelivers only the caller's events.

## Risks

- A tenant with a broken endpoint fills the table. The 30 day limit
  bounds it.
