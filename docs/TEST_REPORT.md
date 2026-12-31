# FairQueue test report

**Executed:** 2026-12-31
**Runtime:** Node.js v22.16.0
**Test runner:** Node built-in `node:test`
**Result:** 17 passed, 0 failed

## Automated scenarios

| # | Scenario | Result |
|---:|---|---|
| 1 | Seed journey and seat inventory | PASS |
| 2 | First ten users receive unique holds; eleventh waits | PASS |
| 3 | Forty concurrent join attempts never oversell ten seats | PASS |
| 4 | Duplicate join reuses queue entry | PASS |
| 5 | Signed queue token bound to entry and user | PASS |
| 6 | Automation-like request challenged and logged | PASS |
| 7 | Challenge code permits the demo user | PASS |
| 8 | Purchase cap prevents another active ticket | PASS |
| 9 | Successful payment confirms and occupies seat | PASS |
| 10 | Failed payment releases seat and admits next user | PASS |
| 11 | Expired hold releases seat and admits next user | PASS |
| 12 | Confirmed booking cancellation returns inventory | PASS |
| 13 | Another user cannot pay for the booking | PASS |
| 14 | Invalid payment outcome / missing idempotency key rejected | PASS |
| 15 | Inventory metrics reconcile | PASS |
| 16 | User can rejoin after payment failure | PASS |
| 17 | User can rejoin after hold expiry | PASS |

## HTTP smoke test

Executed the live HTTP server and verified:

- `GET /api/health` returns success.
- `GET /` serves the browser application.
- `GET /api/journeys` returns the seeded journey.
- `POST /api/queue/join` creates an admission and signed token.
- `GET /api/queue/:id` accepts the signed token.
- `POST /api/bookings/:id/pay` confirms a simulated successful payment.

**Result:** PASS.

## Scope of this report

These tests validate the local single-process demonstrator. They do not establish production readiness, multi-instance correctness, real-world bot detection accuracy, legal compliance, real payment correctness, or performance at 10,000 concurrent users. Those require the production storage/queue adapters, real identity and payment integrations, security review, and dedicated load testing.
