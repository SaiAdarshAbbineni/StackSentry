# Project status

StackSentry is under development. Metadata-only discovery, repository profiles, bounded source analysis, an in-memory graph, and evidence-backed diagnostics are implemented. See the [execution checklist](intelligence-execution.md) for phase verification and remaining limits.

| Task       | Status                                               |
| ---------- | ---------------------------------------------------- |
| SS-001     | Completed                                            |
| SS-002     | Completed                                            |
| SS-003     | In progress                                          |
| SS-004     | In progress                                          |
| SS-005     | Completed                                            |
| SS-006     | Completed                                            |
| SS-007     | Completed                                            |
| SS-008     | Completed                                            |
| SS-009     | Completed                                            |
| SS-010     | Completed                                            |
| SS-011     | Completed                                            |
| SS-012     | Completed                                            |
| SS-013     | Completed                                            |
| SS-014     | Completed                                            |
| SS-015     | Completed                                            |
| SS-016     | Completed                                            |
| SS-017–019 | Verified on Windows                                  |
| SS-020–028 | Verified on Windows                                  |
| SS-030–036 | Verified on Windows                                  |
| SS-040–047 | Verified on Windows, configuration conflict deferred |
| SS-050–054 | Verified on Windows                                  |

SS-001 through SS-004 retain the project owner's supplied statuses. SS-005 establishes development tooling. Its [architecture proposal](../adr/0001-typescript-workspace.md) awaits owner approval. See the [product scope](../specifications/product-scope.md) for planned behavior.

The [CI workflow](../../.github/workflows/ci.yml) is configured and locally validated. GitHub-hosted execution is pending.

## Repository discovery

SS-010 through SS-012 cover the first metadata-only discovery implementation and CLI integration. The CLI reports discovery status, counts, and elapsed time. The engine uses built-in exclusions, bounded traversal, and cooperative cancellation. The project owner accepted the five decisions listed in [ADR 0003](../adr/0003-repository-discovery-boundary.md).

The following discovery work remains open.

- Investigate stronger filesystem containment and add tests for concurrent entry replacement.
- Extend repository-local Git ignore support if Git index or external exclude sources are needed.
- Verify discovery on Linux, including POSIX symlink behavior. Local Windows verification covered junction exclusion.

SS-013 through SS-016 add repository-local ignore rules, bounded text reads, filename-based classification, package inventory, declaration evidence, and human and JSON CLI output. [ADR 0004](../adr/0004-repository-intelligence.md) awaits owner approval.
