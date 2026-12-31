# FairQueue 2.1 — distributed architecture

## Runtime topology

```text
Browser / load clients
        |
   Nginx gateway
        |
  Node.js API instances (stateless)
       / \
      /   \
     v     v
 Redis     MongoDB replica set
 FIFO +   authoritative inventory
 Lua      seats / bookings / audit
 claims   transactions / constraints
   |              ^
   +-- dispatcher-+
          ^
     expiry worker
```

The bundled Compose environment runs a single MongoDB replica-set member so multi-document transactions are enabled. Redis is one persistent instance. Nginx routes to the `app` service; `docker compose up --scale app=2` starts multiple API processes sharing Redis and MongoDB. This is a multi-process demonstrator, not a highly available production topology.

## Authority boundaries

- **Redis** owns queue ordering, idempotent user-to-entry mapping, atomic queue claims, stale-claim index and short-lived dispatcher coordination.
- **MongoDB** is the source of truth for seats, bookings, payment state and audit events.
- A Redis key or lock never grants inventory ownership.
- Seat allocation uses a conditional `AVAILABLE -> HELD` update inside a MongoDB transaction. Booking and audit event are committed in the same transaction.
- Unique indexes protect `(journeyId, seatNumber)`, `queueEntryId` and the one-active-booking-per-user/journey policy.
- Payment settlement checks booking state and hold expiry inside a transaction. A successful confirmation must update exactly one matching held seat or the transaction aborts.
- Cancellation conditionally changes exactly one `BOOKED` seat back to `AVAILABLE` in the same transaction as the booking and audit transition.
- Expiry workers use conditional state transitions so multiple workers cannot expire the same booking twice.

## Queue lifecycle

`WAITING -> CLAIMING -> ADMITTED -> BOOKED`

Terminal branches: `REJECTED`, `PAYMENT_FAILED`, `EXPIRED`, `CANCELLED`.

1. `ENQUEUE` Lua script assigns a monotonic sequence and stores user-to-entry mapping atomically. A repeat join for the same demo account returns the original entry.
2. Dispatcher obtains a Redis `SET NX PX` lock, atomically claims the FIFO head and records the claim in a dedicated sorted set.
3. MongoDB either returns `HELD`, `SOLD_OUT` or `PURCHASE_LIMIT`. Sold-out entries return to the waiting sorted set with their original sequence.
4. The dispatcher marks successful entries `ADMITTED`. Payment success changes `HELD -> BOOKED`; payment failure/expiry changes `HELD -> AVAILABLE`, then dispatch runs again.
5. If a worker crashes between queue claim and Redis acknowledgement, periodic recovery reads stale IDs from the dedicated claim index and reconciles them against MongoDB before requeueing. It does not scan every queue-entry hash on each dispatch.

## HTTP contract

The local and distributed runtime share the browser-facing routes:

- `GET /api/health`, `/api/journeys`, `/api/metrics`
- `POST /api/queue/join`
- `GET /api/queue/:entryId?userId=...` with `x-queue-token`
- `POST /api/bookings/:bookingId/pay` with queue token and idempotency key
- `POST /api/bookings/:bookingId/cancel` with queue token

Payment outcomes are user-selectable only because this is a payment simulation. A production integration must settle only from trusted provider callbacks and server-side verification.

## Running distributed mode

Requirements: Docker Desktop with Compose v2.

```powershell
cd FairQueue\ops
Copy-Item .env.example .env
# Set TOKEN_SECRET to a unique random secret of 32+ characters.
docker compose up --build -d
```

Open `http://localhost:4000`. Check `/api/health`. To start two API instances:

```powershell
docker compose up --build -d --scale app=2
```

Stop with `docker compose down`. `docker compose down -v` deletes the MongoDB and Redis demo volumes.

## Load-test harness

```powershell
cd FairQueue\server
$env:BASE_URL = "http://localhost:4000"
$env:USERS = "1000"
$env:CONCURRENCY = "100"
npm run load
```

The harness discovers the journey ID from `/api/journeys`, then reports HTTP response counts, throughput and p50/p95/p99 latency. It measures queue-join requests; it does not prove 10k simultaneous users or inventory correctness. Increase the demo rate limit only in an isolated test environment and verify invariants after each run.

## Operational hardening still required

- Real authentication and verified identities; demo user IDs are not identity proof.
- Production CAPTCHA/risk provider, privacy review, false-positive appeals and human review.
- Real payment provider with signed webhooks, durable ledger, reconciliation and refunds.
- Shared rate limiting, TLS, Redis ACLs, secret manager, MongoDB HA/backups and restore drills.
- Redis HA, queue retention/compaction, dead-letter handling, durable outbox and stronger fencing for long-running dispatch work.
- Observability, SLOs, alerts, chaos tests and reproducible multi-instance integration tests.
- Legal/operator approval for any real railway inventory, identity, ticket transfer or resale policy integration.

## Honest verification status

The local test suite and local HTTP smoke test have passed. Static contract tests validate intended Redis/Mongo mechanisms. The distributed Redis Lua scripts, MongoDB replica-set transactions, Compose topology and multi-instance behavior have not been live integration-tested in the build environment. Do not describe FairQueue as production-certified or claim a measured 10k-user capacity until those tests run against the actual services.
