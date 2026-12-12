# StackSentry · Local-first architecture intelligence

**One-line description** A TypeScript platform that maps repository architecture and surfaces evidence-backed inconsistencies across source code and Docker Compose.

**Stack** TypeScript, Node.js, pnpm, Fastify, React, Vite, SQLite, Vitest, Playwright, GitHub Actions.

- Built a local-first TypeScript platform that extracts AST and Compose observations, models system dependencies, and surfaces evidence-backed diagnostics through a CLI and React dashboard.
- Implemented bounded worker scans and SQLite snapshots, reusing 99 of 100 source observations after a single-file edit in a controlled benchmark. Built a snapshot-scoped AI workflow that cites evidence and proposes corrections for owner review.
- Created 66 labeled deployment scenarios and five compiled verifiers to validate port, origin, service hostname, and API-contract rules with positive, negative, and unsupported inputs.

[GitHub repository](https://github.com/SaiAdarshAbbineni/StackSentry)

**Interview explanation** Start from a Compose target-port advisory and show the agent's three tool calls, cited hypothesis and owner-reviewed correction plan. Then show the difference between persisted scans after correcting the copied fixture. Explain why a static advisory is evidence for a hypothesis and why an exact patch requires checking the source version. [Architecture agent demonstration](engineering/agent-investigation-demo.md)
