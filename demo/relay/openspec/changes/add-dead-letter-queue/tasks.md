## 1. Storage

- [ ] 1.1 Add the `dead_letters` table and its migration
- [ ] 1.2 Move exhausted deliveries there instead of deleting them

## 2. API

- [ ] 2.1 `GET /dead-letters` for the calling tenant
- [ ] 2.2 `POST /dead-letters/{id}/redeliver` and `POST /dead-letters/redeliver`

## 3. Cleanup and docs

- [ ] 3.1 Delete dead letters older than 30 days
- [ ] 3.2 Update the replay runbook
