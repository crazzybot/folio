## Why

After 24 hours of failed attempts, an event is dropped. Tenants lose events
during long outages and only find out from their own customers. Keeping
them in a dead letter queue lets a tenant see what was lost and send it
again once the endpoint is back.

## What Changes

- Events that exhaust their retries move to a dead letter queue, per
  tenant, instead of being dropped.
- A tenant can list the queue and redeliver one event or all of them.
- Dead letters are kept for 30 days, then deleted.
- The replay runbook points to redelivery instead of the manual SQL.

## Impact

- Affected specs: delivery
- Affected code: the retry worker, the tenant API, a new table
