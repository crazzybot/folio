## Why

Tenants receive every event type and discard most of them, which costs
both sides deliveries they don't want.

## What Changes

- An endpoint lists the event types it wants; Relay sends only those.
- No list means every type, as today.

## Impact

- Affected specs: delivery
- Affected code: the endpoint model, the dispatcher
