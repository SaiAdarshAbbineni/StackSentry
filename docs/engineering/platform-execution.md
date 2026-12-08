# SS-PLATFORM-001 execution checklist

| Gate                                                                   | Tasks                       | Dependency           | Status                                                                |
| ---------------------------------------------------------------------- | --------------------------- | -------------------- | --------------------------------------------------------------------- |
| Foundation audit                                                       | Baseline                    | M4 checkpoint        | Quality checks and compiled CLI fixtures passed                       |
| Persistence design and adapter                                         | SS-060–065                  | Baseline             | Reopen, rollback, retention and snapshot limits exercised             |
| Async design, scheduler, and workers                                   | SS-070–075                  | Verified storage     | FIFO, cancellation, recovery and real worker fixtures exercised       |
| Loopback API and live events                                           | SS-080–087                  | Verified scheduler   | Authenticated HTTP and real SSE exercised                             |
| Dashboard design and foundation                                        | SS-090–093                  | Versioned API        | Same-origin production bundle verified in Chrome on Windows           |
| Repository overview, graph, diagnostics, impact, history, and progress | SS-094–107                  | Dashboard foundation | Browser fixture completed and history reopened after restart          |
| Execution commands and verification                                    | SS-108–109 and phases 17–21 | Implemented layers   | Windows startup smoke test, security review and measurements recorded |

## Plan and decisions

1. Verify the M4 baseline, including the compiled intelligence fixtures. Preserve CLI and engine contracts.
2. Design and test a thin SQLite adapter against temporary databases. Store one versioned graph per result and make retention opt-in. Reject growth over explicit budgets and keep transactions atomic.
3. Build a durable FIFO scheduler using isolated bounded workers. Test cancellation, shutdown, and restart recovery before wiring HTTP.
4. Design the API trust boundary before binding a socket. Verify path authorization, origin and host checks, authentication, pagination, graph limits, and SSE cleanup.
5. Build the dashboard against the verified API, using real empty, incomplete, and completed states. Add bounded graph exploration, evidence investigation, impact, history, and live progress views.
6. Verify the runnable platform and CLI independently, measure interface and storage costs, and document the actual implementation and residual risks.

## Windows verification

Windows 11 build 26300, Node 22.16.0, pnpm 12.26.0, and Chrome 158.0.8127.108. The frozen install preserved the lockfile. Build, typecheck, lint, and formatting passed. Both `pnpm test` and `pnpm test:coverage` passed all 70 tests in 16 files. V8 measured 69.54% statements, 67.20% branches, 56.27% functions, and 71.63% lines. The standalone browser, API, and compiled worker verifiers run outside that coverage process.

The standard suite passed before the coverage retry. The first coverage run timed out in three filesystem-heavy tests. The rerun passed after limiting Vitest to four simultaneous workers. The first browser run caught an authentication component calling a query hook outside its provider. Authentication now runs without storing its token in a mutation cache. The final browser verifier passed.

- `node tools/verify-intelligence.mjs` completed the valid, broken, monorepo, full-stack, and StackSentry fixtures using the independent compiled CLI.
- `node tools/verify-platform.mjs` confirmed completed and partial job persistence, projection redaction, stage events, and reopening under real worker execution.
- `node tools/verify-local-api.mjs` confirmed a 202 response, live progress, bounded graph and evidence queries, and history after restarting.
- `pnpm test:browser` exercised invalid and valid credentials, repository registration, visible scan activity, graph selection and expansion, diagnostic evidence, impact, partial results, larger graph truncation and history after restart.
- A separate production entry-point smoke test launched `apps/server/dist/main.js` and received 200 responses for the dashboard, health, and authenticated repository list.

## Ubuntu WSL verification

An isolated copy on the Linux filesystem in Ubuntu 26.04 LTS under WSL2 used native Linux Node 22.16.0 and pnpm 12.26.0. Frozen install, build, typecheck, lint, format check, and all 70 tests passed. The compiled CLI fixtures, real workers, SQLite restart, and loopback API and SSE verifiers passed. The discovery suite exercised directory-symlink exclusion there. Linux browser automation and hosted CI were outside this run.

## Performance

Single-run local measurements on an AMD Ryzen 7 7435HS with 8 cores, 16 logical processors and 15.8 GiB available as system memory. The full-stack fixture produced 18 nodes, 21 edges and 3 findings. A second scan intentionally hit a discovery limit. The larger browser graph used a generated 120-module import chain. The default scheduler ran one worker. Measurements include file access and command-specific overhead.

| Operation                                                              |                             Observed |
| ---------------------------------------------------------------------- | -----------------------------------: |
| SQLite initialization / read                                           |                      12.06 / 0.49 ms |
| Persist a 21,264-byte snapshot / reopen and read history               |                       6.64 / 2.84 ms |
| Worker scan, completed / partial                                       |                   585.55 / 516.70 ms |
| HTTP scan acceptance / health while scan was active                    |                      35.75 / 3.64 ms |
| Graph / findings page / direct dependencies / impact / history queries | 5.80 / 5.33 / 6.29 / 5.30 / 11.09 ms |
| Dashboard navigation and login / first graph view                      |                    1084.9 / 853.1 ms |
| Small graph filter / select node / expand neighborhood                 |               29.4 / 69.4 / 104.4 ms |
| Larger bounded graph view / switch to grid / expand neighborhood       |              876.9 / 108.8 / 82.9 ms |

Graph timings run to observable browser states and combine fetching, layout startup, rendering, and automation. The HTTP acceptance timing includes local HTTP and durable queue insertion. Isolated graph layout time and per-worker resident memory were not measured. The small and large fixtures do not establish throughput or capacity on production-size repositories. Lazy-loading Cytoscape reduced the initial JavaScript bundle from approximately 695 kB to 247 kB before compression, with a separate 452 kB graph chunk.

## Remaining risks and work

The platform projection excludes literal URL paths, raw source and complete extraction payloads. The independent CLI keeps its existing output and the M4 report-sharing risk still applies. Misleading Express indicators through local aliases and mutable M4 graph snapshots remain known follow-ups. See the [threat model](../security/local-platform-threat-model.md) for filesystem races, token handling, and unencrypted local storage.

Node 22.16.0 still emits an experimental SQLite warning. SSE reconnects from durable state without historical event replay. Live progress reports stage transitions and completed results provide processed counts. Browser filters operate on the loaded page and the graph shows bounded pages and neighborhoods. The storage budget approximates database pages and SQLite journals may use additional disk space. The three platform ADRs remain proposed. Hosted CI remains unverified because this checkout has no remote.
