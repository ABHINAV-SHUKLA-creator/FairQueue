# FairQueue distributed acceptance plan

Use this checklist after starting the Docker Compose environment. Capture terminal output, timestamps, environment configuration (excluding secrets), and the final database counts.

## A. Basic service health

- [ ] `docker compose ps` shows MongoDB, Redis, app and gateway running.
- [ ] `GET /api/health` reports MongoDB and Redis connected.
- [ ] Browser loads the home page, styles and app script.
- [ ] Journey details and metrics load without errors.

## B. Booking lifecycle

- [ ] First ten unique demo users receive unique holds.
- [ ] Eleventh unique user remains waiting.
- [ ] Same user joining twice reuses one queue entry.
- [ ] Successful payment changes exactly one seat from HELD to BOOKED.
- [ ] Failed payment releases the seat and admits the next FIFO user.
- [ ] Expired hold releases the seat and admits the next FIFO user.
- [ ] Confirmed booking cancellation releases the seat.
- [ ] A user cannot pay for or cancel another user's booking.
- [ ] Repeated payment request with the same idempotency key returns a stable replay result.
- [ ] One user cannot create two active bookings for the same journey.

## C. Distributed concurrency

- [ ] Start two API instances with `docker compose up --build -d --scale app=2`.
- [ ] Submit 1,000 unique queue joins at controlled concurrency.
- [ ] Confirm every seat has one and only one state and no seat has two owners.
- [ ] Confirm active bookings never exceed physical seat count.
- [ ] Confirm the inventory reconciliation equation: `available + held + booked = total`.
- [ ] Confirm duplicate join attempts do not create duplicate bookings.
- [ ] Confirm FIFO sequence is monotonic and no waiting entry is skipped under normal admission.

## D. Failure and recovery

- [ ] Terminate an API container during a queue claim and verify stale claim recovery.
- [ ] Restart an API container while other requests continue.
- [ ] Restart Redis in a controlled test and document the effect on queue state.
- [ ] Restart MongoDB in a controlled test and document transaction retry/recovery behavior.
- [ ] Force a payment request to race with hold expiry; verify only one terminal booking state and one seat state commit.
- [ ] Force two cancellation requests to race; verify idempotent terminal state and one seat release.

## E. Performance

Run 1k, 5k and 10k request profiles separately. Record:

- Requests, concurrency and duration.
- Throughput (requests/second).
- p50, p95 and p99 latency.
- HTTP error rate and error categories.
- API CPU and memory.
- Redis latency and memory.
- MongoDB CPU, transaction retries/conflicts and connection pool usage.
- Inventory invariant results after every run.

The included harness measures HTTP join request latency. Use a separate client profile if you need a controlled count of simultaneously connected users or long-polling clients.

## Exit criteria

Do not call the distributed system verified until all basic, lifecycle, concurrency and recovery checks pass. Do not state a supported user capacity until performance results are reproducible on the target deployment and the inventory invariants remain valid under that load.
