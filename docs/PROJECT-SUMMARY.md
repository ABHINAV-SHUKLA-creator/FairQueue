# FairQueue — project brief

## One-line description

FairQueue is a distributed fair-access booking demonstrator that combines a FIFO virtual waiting room with transactional inventory allocation, temporary reservations, idempotent payment simulation and recovery-aware queue coordination.

## Problem

High-demand booking windows can create a race between genuine customers and automated clients. If admission, reservation and payment state are not coordinated, systems risk queue jumping, duplicate reservations, overselling and inventory being stranded by abandoned payment sessions.

## Proposed solution

FairQueue separates **admission order** from **inventory ownership**:

- A server-assigned monotonic sequence establishes FIFO order.
- Redis Lua scripts atomically manage waiting entries and queue claims.
- A distributed dispatcher admits users only when inventory can be reserved.
- MongoDB transactions perform conditional seat holds, payment settlement, expiry and cancellation.
- A short hold gives the admitted user time to complete the simulated payment.
- Failure or expiry releases the seat and makes it available to the next waiting user.
- Signed queue tokens protect entry-specific status and booking operations.
- Transparent risk signals can trigger an additional demo challenge; they do not automatically label a person as a bot.

## Engineering stack

| Layer | Technology | Responsibility |
|---|---|---|
| Browser | HTML, CSS, JavaScript | Queue joining, status, payment simulation and metrics |
| API | Node.js HTTP server | Validation, tokens, routes and orchestration |
| Queue coordination | Redis 7 + Lua | FIFO sequence, idempotent membership, claims and dispatcher lock |
| Durable data | MongoDB 7 + Mongoose | Journey, seat, booking and audit records |
| Concurrency control | MongoDB transactions + unique indexes | Prevent conflicting seat ownership and duplicate active bookings |
| Reverse proxy | Nginx | Gateway and multi-instance routing |
| Packaging | Docker Compose | Local distributed environment |
| Tests | Node.js `node:test` | Behavioral and static contract checks |

## Core invariants

1. A physical seat is in exactly one state: `AVAILABLE`, `HELD` or `BOOKED`.
2. A seat can have at most one current booking owner.
3. Only a valid payment-pending booking with a live hold can be confirmed.
4. A failed, expired or cancelled booking releases only the seat it owns.
5. Queue order is assigned by the server and cannot be selected by a client.
6. A repeated join for an active demo account returns its existing queue entry.
7. A user cannot operate on another user's booking using a mismatched signed queue token.
8. Redis coordinates admission; MongoDB is authoritative for seat ownership.

## What makes the design interesting

- **Two-layer consistency:** ephemeral queue order is separated from durable inventory state.
- **Atomic queue scripts:** enqueue, claim, requeue and state changes are single Redis Lua operations.
- **Transactional inventory:** seat and booking transitions commit together in MongoDB.
- **Crash recovery:** stale claims are indexed separately, and admitted entries are reconciled against MongoDB after process interruption.
- **Idempotency:** duplicate join and payment operations do not create a second booking transition.
- **Fairness-preserving release:** failed/expired holds return inventory to the waiting line without assigning a new priority to earlier users.
- **Auditability:** important state transitions create audit events.

## Verified evidence

- 29 automated tests passed in the build environment.
- Local HTTP smoke test covered browser assets, health, journey listing, metrics, queue admission, status polling, successful payment, cancellation and inventory reconciliation.
- Nginx configuration syntax check passed.
- Small local-demo load smoke: 50 requests, concurrency 10, all 50 successful; measured throughput and latency are documented in `TEST_REPORT_V2.md`.

Distributed Redis/MongoDB integration, multi-instance failure tests and large load profiles remain acceptance work. Do not overstate those as completed.

## Resume-ready project entry

**FairQueue — Distributed Fair Booking and Virtual Waiting Room**
*Node.js, Redis, Lua, MongoDB, Mongoose, Docker Compose, Nginx*

- Designed a FIFO virtual waiting room with server-assigned sequence numbers, duplicate-join protection and signed queue tokens.
- Implemented Redis Lua scripts and distributed dispatcher coordination for atomic queue admission and stale-claim recovery.
- Built MongoDB transactional seat holds, payment-state transitions, expiry and cancellation with conditional updates and unique constraints to protect inventory invariants.
- Added idempotent payment simulation, transparent bot-risk challenge signals, audit events, live inventory metrics and a configurable HTTP load-test harness.
- Verified 29 automated tests and local end-to-end booking flows; documented distributed integration and scalability acceptance gates.

## Interview explanation (about one minute)

“I built FairQueue to explore fairness and consistency in high-demand booking systems. The main design decision was to separate queue ordering from seat ownership. Redis assigns FIFO sequence numbers and coordinates admission through atomic Lua scripts, while MongoDB remains the source of truth for inventory. When a user reaches the front of the queue, the dispatcher creates a temporary seat hold inside a transaction. Payment success confirms the seat; failure or expiry releases it for the next person. I also handled duplicate joins, idempotent payment requests, unique constraints, cancellation, audit events and recovery when an API process stops between queue and database updates. The project is a simulation rather than an IRCTC integration. The local behavior is tested, while live distributed acceptance and load testing are clearly documented as the next verification stage.”
