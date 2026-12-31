# FairQueue architecture and invariants

## Runtime flow

1. Browser submits a journey and demo account identifier.
2. API checks rate limits and evaluates transparent abuse signals.
3. Queue service reuses an existing active queue entry or assigns the next server-side sequence.
4. Dispatcher processes waiting entries in ascending sequence while inventory is available.
5. Each admission creates a temporary hold and a payment-pending booking in one serialized state mutation.
6. Payment success confirms the seat; failure or expiry releases it and triggers the next FIFO admission.
7. Metrics are derived from persisted state; important transitions are appended to the audit log.

## Invariants exercised by tests

- A seat is in exactly one of `AVAILABLE`, `HELD`, or `BOOKED`.
- A seat has at most one current booking owner.
- A booking may be confirmed only while its hold is valid and it is still `PAYMENT_PENDING`.
- A failed or expired hold returns the seat to inventory only if that booking still owns the hold.
- Queue sequence is assigned by the server and is monotonic.
- A repeated join for the same account and journey reuses the active queue entry.
- A status/payment/cancel request requires a signed token bound to both queue entry and account.
- Payment requests require an idempotency key.

## Current consistency model

The local implementation serializes every state mutation in one Node process and persists the resulting JSON snapshot using write-to-temp plus atomic rename. This is useful for learning and deterministic local tests. It is **not** a distributed transaction system. Multiple server processes must not share this JSON file.

## Target production architecture

- React client behind CDN/WAF.
- Stateless API instances.
- Shared Redis for admission queue, rate limiting and ephemeral session state.
- MongoDB replica set as durable source of truth for journeys, inventory, reservations, payments and audit records.
- Conditional database writes / transactions and unique indexes to enforce seat ownership.
- Outbox + idempotent workers for expiry, notifications and payment reconciliation.
- Socket.IO or SSE for live status updates.
- Centralized telemetry, dashboards, alerting and trace correlation.

## Suggested MongoDB constraints for the production implementation

- Unique `(journeyId, seatNumber)` on seats.
- Unique provider transaction reference on payments.
- Unique idempotency key scoped to account and operation.
- Unique active queue membership scoped to `(journeyId, userId)` using a carefully maintained active-membership key.
- Conditional seat transition where the update predicate requires `status: AVAILABLE`.
- Booking transition updates must include the expected prior status and an unexpired hold predicate.

Do not infer seat ownership from Redis. Redis can coordinate admission, but durable inventory state is authoritative.
