# Operations guide

## Startup order

Docker Compose starts MongoDB, initializes a single-node replica set, starts Redis, then starts the API and Nginx gateway. The API waits for MongoDB and Redis connections before accepting traffic.

## Useful commands

```powershell
# From FairQueue\ops
docker compose up --build -d
docker compose ps
docker compose logs -f app
docker compose logs -f gateway
docker compose restart app
docker compose up -d --scale app=2
docker compose down
```

To remove all demo state, including MongoDB and Redis volumes:

```powershell
docker compose down -v
```

This permanently deletes local demo data.

## Configuration

| Variable | Default | Meaning |
|---|---:|---|
| `TOKEN_SECRET` | required | HMAC secret; use a unique random value of 32+ characters |
| `HOLD_SECONDS` | 60 | Payment hold duration, 10–600 seconds |
| `DEMO_SEATS` | 10 | Seed seat count, 1–100000 |
| `RATE_LIMIT_MAX` | 120 | Per-IP request limit per minute per API instance |
| `TRUST_PROXY` | true in Compose | Trust first `X-Forwarded-For` value from the bundled Nginx gateway |

Only enable trusted proxy handling when the service is reachable exclusively through a proxy you control. Do not expose the app container directly to untrusted networks while trusting arbitrary forwarded headers.

## Data and recovery boundaries

- MongoDB stores journeys, seats, bookings and audit events.
- Redis stores queue ordering, entry state, user-to-entry mapping and dispatcher coordination.
- The Compose MongoDB replica set is a single node to enable transactions; it has no failover redundancy.
- Redis uses AOF persistence, but a single Redis container is not highly available.
- The queue recovery worker reconciles stale CLAIMING entries against MongoDB every five seconds.
- Backups, restore drills, Redis HA, database HA and disaster-recovery objectives are not configured in this demo.

## Monitoring suggestions for a real deployment

Add structured logs with correlation IDs, Prometheus metrics, distributed traces, alerts for queue depth and payment-hold expiry, MongoDB transaction retry counts, Redis command latency, process saturation and inventory invariant failures. Keep audit records immutable through an appropriately secured retention and access-control policy.
