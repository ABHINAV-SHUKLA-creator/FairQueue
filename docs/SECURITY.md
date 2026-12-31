# Security and abuse model

## Current safeguards in the demonstrator

- HMAC-signed queue tokens are bound to a queue entry and demo account ID.
- Request bodies have a size limit.
- User IDs are validated and a basic per-IP request limiter is enabled.
- Queue sequence numbers are assigned by the server, not accepted from the browser.
- Redis Lua scripts make queue transitions atomic on one Redis primary.
- MongoDB transactions conditionally move a seat between AVAILABLE, HELD and BOOKED.
- Unique indexes protect seat identity, queue-entry booking identity and the one-active-booking-per-user/journey policy.
- Payment settlement accepts an idempotency key and is a simulation only.
- Audit events are written with booking state transitions.

## Threats not solved by this demo

- Demo user IDs are self-asserted strings, not verified identities.
- The demo challenge is not a production CAPTCHA or bot-detection model.
- User/device/IP rotation, distributed bot farms, account takeover, collusion and resale cannot be reliably detected by the current heuristics.
- The in-process rate limiter is not globally consistent across API instances; a shared Redis limiter is required for production.
- A user can select simulated payment success. This must never be mistaken for payment verification.
- No real identity, ticket-transfer, refund or railway operator policy integration exists.

## Required before real deployment

1. Integrate a trusted identity provider and verify account ownership; do not trust a browser-supplied account ID.
2. Integrate a production challenge/risk provider, privacy review, false-positive appeal path and human review.
3. Use a real payment provider with signed webhooks, server-side verification, reconciliation, refunds and durable payment ledger.
4. Add a shared rate limiter, trusted-proxy configuration, TLS, Redis ACLs, secret management and least-privilege database accounts.
5. Add Redis and MongoDB HA, backups, restore tests, retention policies and incident response procedures.
6. Add audit integrity controls, observability, alerting, chaos tests and security testing.
7. Obtain explicit operator authorization and legal review before connecting to any railway inventory or identity system.

FairQueue is an educational booking-engine simulation, not a guarantee that bots or scalpers are eliminated.
