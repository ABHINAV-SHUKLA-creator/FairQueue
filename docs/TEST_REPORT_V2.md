# FairQueue 2.1 — Test and verification report

## Environment

- Node.js: v22.16.0
- npm: 10.9.2
- Test runner: Node.js built-in `node:test`
- Distributed dependencies: not available in the build environment

## Executed successfully

Command: `npm test` from `server/`.

- **29 tests passed, 0 failed.**
- 17 local-demo behavioral tests cover queue order, concurrency, duplicate joins, signed tokens, abuse challenge, ticket cap, payment success/failure, expiry, cancellation, authorization and inventory reconciliation.
- 12 distributed contract tests check Redis Lua script structure, atomic claim/recovery/lock patterns, Mongo unique constraints, transaction usage, conditional seat updates, distributed route compatibility, cancellation and the active-booking uniqueness rule.
- `node --check` passed for all JavaScript and MJS files under `server/src`, `server/test` and `server/scripts`.
- `nginx -t -c ops/nginx.conf` passed against the available Nginx 1.22 binary.

### Local HTTP smoke test

Started the local server on a temporary port and verified:

- `/`, `/styles.css` and `/app.js` return HTTP 200.
- `/api/health`, `/api/journeys` and `/api/metrics` return HTTP 200.
- Queue join returns HTTP 201 and creates an admitted entry.
- Signed-token queue status returns HTTP 200 with a pending booking.
- Simulated successful payment returns HTTP 200.
- A subsequent status poll reports `CONFIRMED`.
- Confirmed booking cancellation returns HTTP 200 and status `CANCELLED`.
- Final inventory reconciles to 10 available, 0 held and 0 booked seats.

## Not executed — do not treat as passed

The build environment did not provide Docker, Redis Server or MongoDB. An npm install attempt timed out. Consequently, the following remain unverified against live services:

- Docker Compose image build and startup.
- MongoDB replica-set initialization and real transaction behavior.
- Redis Lua execution and actual multi-instance dispatcher locking.
- Cross-process concurrency, process-kill recovery and Redis/Mongo restart behavior.
- Distributed cancellation and payment/expiry races against real MongoDB.
- 1k/5k/10k load profiles and resource measurements.

The distributed contract tests are static source checks. They validate that intended mechanisms are present, not that the live infrastructure behaves correctly under failure.

## Release decision

**Local demo: verified for the scenarios above.**

**Distributed demo: implementation packaged; live integration verification pending.** Run every item in `ACCEPTANCE-PLAN.md` before describing distributed behavior as verified. Do not claim production readiness, real railway compatibility, fraud prevention guarantees or a measured concurrency ceiling.

## Local load-harness smoke test

A small local-demo run completed successfully: 50 queue-join requests at concurrency 10, 50 HTTP 201 responses and 0 failures. Observed in this one-off container run: 286.36 requests/second, p50 28.64 ms, p95 61.28 ms and p99 61.95 ms. This is a local-demo smoke measurement only, not a distributed benchmark or a capacity claim.
