# delivery Specification

## Purpose

How Relay hands an event to a tenant's endpoint, and what it does when the
endpoint doesn't accept it.

## Requirements

### Requirement: Signed delivery

The system SHALL sign every delivery as the signed payloads spec says.

#### Scenario: A delivery is signed

- **WHEN** Relay posts an event to an endpoint
- **THEN** the request carries a `Relay-Signature` header

### Requirement: Retries

The system SHALL retry a failed delivery with exponential backoff, for
up to 24 hours (ADR 0005).

#### Scenario: The endpoint is down

- **WHEN** an endpoint answers 503
- **THEN** Relay tries again after the next backoff interval

### Requirement: Delivery receipts

The system SHALL record each attempt's status code and duration, and show
the last 50 to the tenant.
