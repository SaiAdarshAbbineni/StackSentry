# StackSentry · Local-first architecture intelligence

**One-line description** A TypeScript platform that maps repository architecture and surfaces evidence-backed inconsistencies across source code and Docker Compose.

**Stack** TypeScript, Node.js, pnpm, Fastify, React, Vite, SQLite, Vitest, Playwright, GitHub Actions.

- Built a local-first TypeScript platform that extracts AST and Compose observations, models system dependencies, and surfaces evidence-backed diagnostics through a CLI and React dashboard.
- Implemented asynchronous scans using bounded Node.js worker threads, SQLite snapshots and server-sent events. Reused 99 of 100 source observations after a single-file edit in the controlled incremental benchmark.
- Created 66 labeled deployment scenarios and five compiled verifiers to validate port, origin, service hostname, and API-contract rules with positive, negative, and unsupported inputs.

[GitHub repository](https://github.com/SaiAdarshAbbineni/StackSentry)

**Interview explanation** Show a service bound to an Express entry point, a Compose target-port advisory with source evidence, and the difference between two persisted scans after you correct the copied fixture. Explain why identifying the intended service requires explicit evidence, and why a static advisory does not prove a runtime failure. [Demo guide](demo-guide.md)
