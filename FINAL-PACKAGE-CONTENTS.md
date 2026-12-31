# FairQueue final package contents

This archive contains the complete FairQueue 2.1 project in one folder, including hidden configuration templates and Git publishing instructions.

- Browser client and styling
- Node.js server and distributed server entry point
- Redis queue scripts and adapter
- MongoDB models, connection, and transactional repository
- Queue dispatcher and hold-expiry workers
- Unit and contract tests
- Docker Compose, Nginx, and MongoDB initialization
- Environment templates (`.env.example` only; no real secrets)
- Architecture, security, operations, acceptance, demo, and test documentation
- GitHub staging/commit/push guide

Run the automated tests from `FairQueue/server` with `npm test` after installing the declared dependencies where required. Live Redis/MongoDB replica-set and multi-instance integration tests must be run in a Docker-enabled environment; do not interpret static contract tests as live infrastructure verification.
