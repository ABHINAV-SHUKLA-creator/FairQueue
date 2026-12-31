# FairQueue — 6-minute demonstration script

## Before the demo

1. Start the local demo or the distributed Compose stack.
2. Open `http://localhost:4000`.
3. Use only fictional demo IDs. Do not enter personal or payment information.
4. Open a second browser window if you want to show a separate waiting passenger.

## 0:00–0:45 — Explain the problem

“During a high-demand booking window, many users compete for limited seats. If the system does not coordinate admission and inventory correctly, automated clients can overwhelm the service, users may be skipped, and abandoned payment sessions can strand seats.”

## 0:45–1:30 — Explain the architecture

Show the architecture diagram in `ARCHITECTURE-V2.md`.

“The key design decision is that Redis decides who is next, but MongoDB decides who owns a seat. The queue and the inventory are deliberately separate.”

## 1:30–2:30 — Demonstrate queue admission

1. Join with `passenger-001`.
2. Show the assigned queue status and temporary hold.
3. Join again with the same ID and explain duplicate-join reuse.
4. Use distinct IDs in another browser to show the waiting queue once the ten demo seats are held.

## 2:30–3:30 — Demonstrate payment and release

1. Simulate successful payment for one held seat and show `CONFIRMED`.
2. In another test, simulate failed payment.
3. Show that the seat returns to inventory and the next FIFO user is admitted.

## 3:30–4:15 — Demonstrate expiry/cancellation

Explain that the hold expires after the configured duration. Confirmed demo bookings can also be cancelled, returning the seat to inventory.

## 4:15–5:15 — Explain engineering safeguards

Cover:

- Redis Lua scripts for atomic queue operations.
- MongoDB transactions and conditional seat updates.
- Unique indexes for seat and active booking constraints.
- Idempotency keys for simulated payment requests.
- Stale claim recovery and reconciliation of admitted entries after an API interruption.
- Audit events and inventory reconciliation.

## 5:15–6:00 — Be precise about test evidence

“The local suite has 29 passing automated tests and local HTTP smoke coverage. The distributed runtime is packaged with Redis, MongoDB and Nginx, but live service integration and large-scale multi-instance load tests still need to run on a Docker-enabled environment. I am not claiming production certification or a 10,000-user capacity without those measurements.”

## Strong closing statement

“FairQueue demonstrates a practical approach to fairness and consistency: preserve queue order, make inventory ownership transactional, and recover safely when a process fails between those two layers.”
