# FairQueue 2.1 — Distributed Fair Booking Demonstrator

FairQueue is a portfolio-grade engineering demonstrator for high-demand booking. It combines a FIFO virtual waiting room, abuse friction, short-lived seat holds, transactional inventory allocation, idempotent payment simulation, expiry recovery and an audit trail.

> **Scope:** FairQueue is a standalone simulation. It is not affiliated with, connected to, or authorized by IRCTC or Indian Railways. It does not access official booking systems, automate bookings, or process real payments. Never enter real identity or payment information.

## What is included

- Browser booking interface with live queue state and inventory metrics.
- Server-assigned FIFO sequence and duplicate-join reuse.
- Signed queue token bound to the queue entry and demo account.
- Local anti-abuse heuristics and request throttling.
- Temporary seat holds with configurable expiry.
- Simulated payment success/failure and idempotency checks.
- Seat release on failure, expiry and cancellation.
- Distributed runtime using Redis Lua scripts for queue ordering and MongoDB transactions for authoritative inventory.
- Distributed dispatcher coordination, stale-claim recovery and recurring recovery scans.
- Unique seat, queue-entry and active-user booking constraints.
- Docker Compose environment with MongoDB replica set, Redis, scalable API instances and Nginx gateway.
- Load-test harness reporting throughput and latency percentiles.
- Architecture, threat model, operations and test evidence documents.

## Requirements

### Local demo
- Node.js 20 or newer.
- No npm packages are required.

### Distributed demo
- Docker Desktop with Docker Compose v2.
- Internet access on first build so Docker can pull the base images and npm dependencies.

## 1. Run the local demo (fastest)

Open PowerShell in the extracted `FairQueue` directory:

```powershell
cd server
npm test
npm start
```

Open **http://localhost:4000**. The local demo stores its state in a JSON file under `server/data/`.

Try these scenarios:

1. Join using a demo account ID such as `passenger-001`.
2. Join again with the same ID to verify that the original queue entry is reused.
3. Use ten different IDs to occupy the ten demo holds; the next user waits.
4. Simulate a successful payment and verify the confirmed ticket.
5. Simulate a failed payment and verify that the next waiting user is admitted.
6. Confirm a booking and cancel it to return the seat to inventory.

## 2. Run the distributed stack

Open Docker Desktop and wait until it reports that the engine is running. In PowerShell:

```powershell
cd ops
Copy-Item .env.example .env
notepad .env
```

Replace `TOKEN_SECRET` with a random value of at least 32 characters. Keep the other defaults for the first run. Save the file, then start the stack:

```powershell
docker compose up --build -d
docker compose ps
docker compose logs -f app
```

Open **http://localhost:4000** for the same browser interface. Check **http://localhost:4000/api/health**; both MongoDB and Redis should report `connected`.

Stop without deleting data:

```powershell
docker compose down
```

Reset the disposable demo database and Redis data (destructive):

```powershell
docker compose down -v
```

## 3. Scale the API to multiple instances

The Nginx gateway routes requests to the Compose `app` service. To run two API containers:

```powershell
cd ops
docker compose up --build -d --scale app=2
docker compose ps
```

Both instances share Redis and MongoDB. The Redis dispatcher lock coordinates admission; MongoDB remains authoritative for seat ownership. The bundled Compose database is a **single-node replica set for transaction support**, not a highly available production cluster. Redis is also a single instance in this demo.

## 4. Run a controlled load test

With the distributed API running, open another PowerShell terminal:

```powershell
cd FairQueue\server
$env:BASE_URL = "http://localhost:4000"
$env:USERS = "1000"
$env:CONCURRENCY = "100"
npm run load
```

The script prints completed requests, HTTP failures, throughput, p50/p95/p99 latency and maximum latency. To avoid the demo rate limiter blocking a deliberate load test, set a higher limit **only in the isolated local environment** in `ops/.env`, for example `RATE_LIMIT_MAX=15000`, then recreate the stack:

```powershell
cd ..\ops
docker compose up -d --force-recreate
```

Increase the workload gradually (1,000 → 5,000 → 10,000 requests). This harness measures HTTP queue-join requests; it does not, by itself, prove 10,000 simultaneous active users or booking correctness. Verify database invariants and resource usage alongside latency. Do not publish capacity claims until you have run and retained the measurements on the target environment.

## API overview

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Runtime and dependency health |
| GET | `/api/journeys` | Demo journey details |
| GET | `/api/metrics` | Available, held, booked and waiting counts |
| POST | `/api/queue/join` | Join or resume the FIFO queue |
| GET | `/api/queue/:entryId?userId=...` | Get queue and booking state; requires `x-queue-token` |
| POST | `/api/bookings/:bookingId/pay` | Simulate payment; requires queue token and idempotency key |
| POST | `/api/bookings/:bookingId/cancel` | Cancel a confirmed demo booking |

All booking operations are simulations. See `docs/ARCHITECTURE-V2.md` for lifecycle and data ownership details.

## Presentation and interview material

- `docs/PROJECT-SUMMARY.md` — problem, architecture, engineering decisions, resume bullets and interview explanation.
- `docs/DEMO-SCRIPT.md` — a six-minute walkthrough for a project review or interview.

## Test status

The current build has **29 automated tests passing** and a successful local HTTP smoke test covering static assets, health, journey listing, metrics, queue join, status polling, simulated payment confirmation, cancellation and inventory reconciliation. All JavaScript files pass `node --check`.

The build environment did not have Docker, Redis or MongoDB, and npm registry access timed out. Therefore, the distributed Redis Lua scripts, MongoDB replica-set transactions, multi-instance crash recovery and load-test profiles have **not** been live integration-tested here. Static contract tests are not a substitute for those checks. Read `docs/TEST_REPORT_V2.md` and `docs/ACCEPTANCE-PLAN.md` before making performance or production-readiness claims.

## Design rule

**Redis decides who is next; MongoDB decides who owns the seat.** Queue position and distributed locks never grant seat ownership. Seat transitions are committed by conditional writes in MongoDB transactions.

## Repository layout

```text
FairQueue/
├── client/                 Browser UI
├── docs/                   Architecture, security, operations and test evidence
├── ops/                    Docker Compose, Mongo replica-set init and Nginx gateway
└── server/
    ├── src/                Local and distributed API runtimes
    ├── test/               Behavioral and static contract tests
    └── scripts/            HTTP load-test harness
```
