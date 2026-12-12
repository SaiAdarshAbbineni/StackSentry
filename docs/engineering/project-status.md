# Project status

StackSentry is under development. Metadata-only discovery, repository profiles, bounded source analysis, an architecture graph, and evidence-backed diagnostics are implemented. The local platform adds SQLite history, bounded scan workers, a loopback API, and a browser dashboard. See the [intelligence checklist](intelligence-execution.md) and [platform checkpoint](platform-execution.md) for verification and remaining limits.

| Task       | Status                                                                  |
| ---------- | ----------------------------------------------------------------------- |
| SS-001     | Completed                                                               |
| SS-002     | Completed                                                               |
| SS-003     | In progress                                                             |
| SS-004     | In progress                                                             |
| SS-005     | Completed                                                               |
| SS-006     | Completed                                                               |
| SS-007     | Completed                                                               |
| SS-008     | Completed                                                               |
| SS-009     | Completed                                                               |
| SS-010     | Completed                                                               |
| SS-011     | Completed                                                               |
| SS-012     | Completed                                                               |
| SS-013     | Completed                                                               |
| SS-014     | Completed                                                               |
| SS-015     | Completed                                                               |
| SS-016     | Completed                                                               |
| SS-017–019 | Verified on Windows                                                     |
| SS-020–028 | Verified on Windows                                                     |
| SS-030–036 | Verified on Windows                                                     |
| SS-040–047 | Verified on Windows, configuration conflict deferred                    |
| SS-050–054 | Verified on Windows                                                     |
| SS-060–065 | SQLite migrations, snapshots, and history verified on Windows           |
| SS-070–075 | Bounded workers, cancellation, and restart recovery verified on Windows |
| SS-080–087 | Loopback REST API and authenticated progress verified on Windows        |
| SS-090–107 | Dashboard workflows verified in Chrome on Windows                       |
| SS-108–109 | Local startup and verification commands exercised on Windows            |

SS-001 through SS-004 retain the project owner's supplied statuses. SS-005 establishes development tooling. Its [architecture proposal](../adr/0001-typescript-workspace.md) awaits owner approval. See the [product scope](../specifications/product-scope.md) for planned behavior.

The [CI workflow](../../.github/workflows/ci.yml) is configured and locally validated. GitHub-hosted execution is pending.

## Repository discovery

SS-010 through SS-012 cover the first metadata-only discovery implementation and CLI integration. The CLI reports discovery status, counts, and elapsed time. The engine uses built-in exclusions, bounded traversal, and cooperative cancellation. The project owner accepted the five decisions listed in [ADR 0003](../adr/0003-repository-discovery-boundary.md).

The following discovery work remains open.

- Investigate stronger filesystem containment and add tests for concurrent entry replacement.
- Extend repository-local Git ignore support if Git index or external exclude sources are needed.
- Verify discovery on the hosted Ubuntu runner. The directory-symlink exclusion test passed on Ubuntu WSL and the equivalent Windows junction test passed locally.

SS-013 through SS-016 add repository-local ignore rules, bounded text reads, filename-based classification, package inventory, declaration evidence, and human and JSON CLI output. [ADR 0004](../adr/0004-repository-intelligence.md) awaits owner approval.

## Local platform

M5 and M6 have a runnable implementation. The standard test suite and backend verifiers passed on Windows and Ubuntu WSL. The dashboard browser workflow passed in Chrome on Windows. Linux browser verification and hosted CI remain pending. The [platform ADRs](../adr/README.md) for SQLite, scan workers, and loopback delivery await owner approval. The [threat model](../security/local-platform-threat-model.md) records residual risks.

## Architecture investigations and incremental analysis

The optional investigation path supports bounded local model tools, follow-up questions, and validated citations from one stored scan. The worker scheduler supports full and incremental modes with isolated caches. Opt-in monitoring feeds the existing queue, and the dashboard compares compatible stored snapshots. See the [M7/M8 execution checklist](ai-incremental-execution.md) for verification and residual limitations.

## Advanced architecture intelligence

M9 adds a navigable system view, static Dockerfile and Compose observations, exact package policy checks, module environment-variable contracts, and an opt-in standalone deployment model with scoped port, origin, hostname and direct-route advisories. Effective Compose overlays, runtime networking, automatic strong entry-point binding, broader policy types, and hosted verification remain open. [M9 execution checklist](architecture-intelligence-execution.md) · [Hardening checkpoint](architecture-hardening-execution.md)
