# SS-INTELLIGENCE-001 execution checklist

## Phase gates

| Phase                                                                    | Tasks                           | Depends on       | Status              |
| ------------------------------------------------------------------------ | ------------------------------- | ---------------- | ------------------- |
| 1. Foundation audit and discovery hardening                              | SS-017–019                      | Existing profile | Verified on Windows |
| 2. Static analysis design                                                | SS-020–021                      | Phase 1          | Specified           |
| 3–4. Static analysis engine, contract, and tests                         | SS-022–028 and contract testing | Phase 2          | Verified on Windows |
| 5. Architecture graph design                                             | SS-030–031                      | Phase 4          | Specified           |
| 6. Architecture graph engine                                             | SS-032–036                      | Phase 5          | Verified on Windows |
| 7. Diagnostic engine design                                              | SS-040–041                      | Phase 6          | Specified           |
| 8. Diagnostic engine and rules                                           | SS-042–047                      | Phase 7          | Verified on Windows |
| 9. Core orchestration                                                    | SS-050–051                      | Phase 8          | Verified on Windows |
| 10. CLI integration                                                      | SS-052–054                      | Phase 9          | Verified on Windows |
| 11–14. End-to-end fixtures, performance, documentation, and verification | Assignment phases 11–14         | Phase 10         | Verified on Windows |

## Implementation plan

1. Verify the existing workspace and inventory, then test and fix concrete safety defects. Benchmark small, medium, large, nested, and ignored inputs with generated fixtures.
2. Design the static evidence schema before introducing its workspace. Use the TypeScript parser with isolated in-memory source files. Keep filesystem reads in the existing core reader and resolve against the retained inventory.
3. Verify extraction and bounded resolution with source fixtures. Treat unsupported and incomplete analysis conservatively.
4. Design and verify the graph contract, build deterministic adjacency indexes, then implement bounded traversal and strongly connected components.
5. Design diagnostics to consume typed evidence from the earlier engines. Gate each rule on adequate evidence and preserve incomplete states.
6. Compose completed stages in core, expose only verified functionality through CLI, and exercise the entire pipeline with local fixtures.
7. Measure stage costs and document the algorithms and limitations. Run the full quality suite at each dependency gate.

## Decisions and limitations

- Preserve existing workspace edits and architecture statuses. The CLI remains a presentation boundary.
- Filesystem containment remains best effort on a changing tree. Windows is the available verification platform.
- Target repositories supply data only. No commands, package installation, configuration evaluation, or network resolution use the target.

## Verification and resume

Baseline frozen install, build, typecheck, lint, formatting, test, and coverage passed. Baseline tests were 36 across 7 files. Discovery now compares pre- and post-enumeration inode and device values. The regression fixture replaces a directory at the same path and verifies that the buffered replacement contents are discarded. Phase 1 finished with 37 tests passing across 7 files. Stronger race protection and Linux verification remain open.

Static analysis uses a pinned runtime Compiler API, matching the existing compiler version. The [specification](../specifications/static-analysis.md) describes the evidence positions, supported syntax, and resolution limits. Static analysis passed 42 tests across 9 files. The graph gate passed 46 tests across 10 files. The initial diagnostic engine gate passed 49 tests across 11 files.

## Phase 1 benchmark

Run `pnpm build` and `node tools/benchmark-intelligence.mjs`. Generated fixtures used Windows x64, Node.js 22.16.0, and an AMD Ryzen 7 7435HS. Fixture creation is excluded. Each row shows one discovery run followed by a profile run on the same fixture. Peak RSS is the cumulative process high-water mark. Results depend on cache state and are not throughput guarantees.

| Workload                                         | Files returned | Directories visited | Discovery ms | Profile ms | Process peak RSS KiB |
| ------------------------------------------------ | -------------: | ------------------: | -----------: | ---------: | -------------------: |
| 100 files                                        |            100 |                   1 |         13.3 |       11.6 |               42,500 |
| 1,000 files                                      |          1,000 |                   1 |         80.7 |       80.8 |               42,660 |
| 10,000 files                                     |         10,000 |                   1 |        732.6 |      767.6 |               59,304 |
| 40 nested levels                                 |            100 |                  41 |         46.0 |       42.7 |               61,036 |
| 100 files plus 10,000 under an ignored directory |            100 |                   1 |         10.4 |        9.3 |               61,036 |

## Integrated verification and resume

Final frozen install, build, typecheck, lint, formatting, tests, and coverage passed. The integrated suite passed 53 tests in 12 files with 87.01% statement, 82.25% branch, 91.75% function, and 90.62% line coverage. The compiled CLI verifier parsed scan, graph, and diagnose JSON on StackSentry and all four generated fixture applications. The self-scan caught a false unresolved-import finding for excluded build output. The resolver now treats mandatory exclusions and possible Git-ignore misses as unsupported. The first expanded executable test timed out while spawning separate compilers. Compiling the same temporary packages in one TypeScript build invocation preserved isolation and passed.

No implementation blocker remains for the supported Windows scope. Linux, POSIX symlink behavior, and remote workflow execution remain unverified. Filesystem races, full module resolution, Git-index semantics, and deployment-aware configuration diagnosis remain open. Start follow-up work by running the full suite and fixture verifier on Linux, including ignore, safe read, path resolution, and cancellation checks. ADRs 0005 and 0006 await owner approval.

## Integrated benchmark

This run used the same host and added a dependency chain to the 1,000-file case. Stage times in milliseconds are from the integrated scan except for the separate cycle query. The 10,000-file scan returned a partial result after parsing 2,000 files. Peak RSS is cumulative process high-water memory.

| Workload                     | Parsed | Discovery | Profiling | Static analysis | Graph | Cycle query | Diagnostics |   Total | Peak RSS KiB |
| ---------------------------- | -----: | --------: | --------: | --------------: | ----: | ----------: | ----------: | ------: | -----------: |
| 100 files                    |    100 |      10.1 |       0.1 |           142.0 |   2.2 |         0.2 |         1.9 |   156.6 |      111,480 |
| 1,000 chained files          |  1,000 |      82.8 |       1.3 |         1,275.6 |  15.1 |         1.5 |         8.7 | 1,384.0 |      119,240 |
| 10,000 files                 |  2,000 |     729.6 |       4.8 |         2,618.5 |  15.4 |         0.7 |         6.0 | 3,374.7 |      148,604 |
| 40 nested levels             |    100 |      52.0 |       0.2 |           431.3 |   1.5 |         0.0 |         1.0 |   486.0 |      155,400 |
| 100 files and 10,000 ignored |    100 |       9.0 |       0.1 |           132.7 |   0.7 |         0.0 |         0.3 |   142.9 |      156,336 |

Static analysis dominated this workload. Each source read revalidates its path. A separate CPU and filesystem profile would be needed to attribute costs precisely. Full JSON includes stage data and evidence indexes. Use the focused graph or diagnostic envelope when only that view is needed.
