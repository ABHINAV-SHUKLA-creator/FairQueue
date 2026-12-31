# FairQueue threat model

| Threat | Current demo control | Production requirement |
|---|---|---|
| Request flooding | Per-process limiter; configurable load-test ceiling | WAF and shared distributed limiter |
| Automated clients | User-agent/rate signals trigger a demo challenge | Layered bot management, telemetry and human review |
| Queue token replay | HMAC-signed entry/account-bound token | Short-lived rotating credentials and secure session binding |
| Duplicate queue entries | Atomic Redis user-to-entry mapping | Durable unique membership constraint and reconciliation |
| Double allocation | Mongo conditional seat update in transaction | Same control plus multi-region design review and chaos testing |
| Abandoned holds | Mongo expiry worker and stale-claim recovery | Durable scheduled workers, outbox and reconciliation |
| Duplicate payment request | Idempotency key and booking state check | Durable idempotency ledger and provider reference uniqueness |
| Unauthorized booking action | Signed token and account ownership check | Real authentication, authorization and audit trail |
| False-positive fraud flag | Challenge rather than automatic ban | Explainability, appeals, bias testing and human review |
| Data exposure | No real PII collected; demo secrets | Encryption, retention limits, access controls and privacy review |

## Important limitations

- Demo account IDs are self-asserted strings, not verified identities.
- The demo challenge code is `FAIRQUEUE`, not a production CAPTCHA.
- User/device/IP rotation, bot farms, account takeover, collusion and resale cannot be reliably detected by these heuristics.
- The rate limiter is process-local. It is not globally consistent across API instances.
- The browser can select simulated payment success. This is not payment verification.
- The Compose database is a single-node replica set and Redis is a single instance; neither provides HA.

## Out of scope

- Connecting to or automating IRCTC or any official railway booking platform.
- Collecting Aadhaar, passport, card or UPI credentials.
- Real payment processing.
- Making legal determinations that a passenger is a scalper.
- Treating shared IP, device or network latency as proof of abuse.

## Required before real deployment

1. Integrate trusted identity and account verification.
2. Integrate a production challenge/risk provider, privacy review and appeals process.
3. Use a payment provider with signed webhooks, server-side verification, reconciliation and refunds.
4. Use a shared rate limiter, trusted proxy, TLS, Redis ACLs and secret management.
5. Add Redis/MongoDB HA, backups, restore tests and retention controls.
6. Add audit integrity, observability, alerting, chaos and security testing.
7. Obtain operator authorization and legal review before any real railway integration.

FairQueue is an educational booking-engine simulation, not a guarantee that bots or scalpers are eliminated.
