## ADDED Requirements

### Requirement: Dead letter queue

The system SHALL keep an event that exhausted its retries in the tenant's
dead letter queue for 30 days.

#### Scenario: The last attempt fails

- **WHEN** an event is still failing after 24 hours
- **THEN** the event is in the tenant's dead letter queue

### Requirement: Redelivery

The system SHALL let a tenant redeliver one dead letter, or all of them.
