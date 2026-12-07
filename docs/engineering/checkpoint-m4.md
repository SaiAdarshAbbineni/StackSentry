# M4 pre-commit checkpoint

**Review** SS-CHECKPOINT-001. The Windows pipeline is ready for a local engineering checkpoint with the findings below recorded. Output sharing and cross-platform release validation remain open.

## Implemented scope

The CLI invokes core, which profiles the repository once through discovery and a bounded text reader. Static analysis parses JS and TS syntax into source evidence. The graph indexes deterministic relationships in memory, and diagnostics consumes those relationships and their evidence. `scan`, `graph`, and `diagnose` provide human or versioned JSON output. The legacy `scan --json` still emits the profile-only schema.

The six rules cover module cycles, supported relative resolution misses, undeclared workspace relationships, declared workspace package cycles, and advisory HTTP endpoint and method mismatches. Configuration-conflict detection remains deferred because duplicate ports alone provide insufficient evidence.

## Review findings

| Priority                | Confirmed finding                                                                                                                                                                                                                                                  | Impact and follow-up                                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High for report sharing | Static HTTP extraction rejects URL userinfo, query strings, and fragments, but preserves literal pathname segments in report data. A synthetic path marker survived extraction. [Endpoint extraction](../../packages/static-analysis/src/extract.ts#L43)           | A repository can store a secret in a literal URL path. Treat report JSON as sensitive repository data and define an explicit redaction or export policy before sharing reports. |
| Medium                  | Express indicators rely on the literal import spelling even when the supported alias resolver maps that spelling to a local module. A synthetic local alias yielded a route indicator. [Binding extraction](../../packages/static-analysis/src/extract.ts#L183)    | A local substitute can produce misleading route evidence. Gate provenance on known local resolution results and add a regression fixture.                                       |
| Medium                  | Graph serialization exposes the same mutable edge objects used in adjacency indexes. Mutating a serialized edge endpoint changed the object returned by the old index without updating the new index. [Graph serialization](../../packages/graph/src/graph.ts#L70) | Define snapshot ownership and protect indexed graph data from caller mutation before exposing it to independent consumers.                                                      |

## Diff, package boundaries, and security

Before writing this checkpoint, the worktree had 20 modified tracked files and 61 untracked files, with nothing staged. The candidate path inventory contained no generated outputs or environment files. Git ignore checks confirmed that representative `dist`, coverage, and dependency files are ignored. Git reported Windows line-ending normalization warnings.

Manifests establish an acyclic workspace dependency chain. CLI imports core, core depends on the engines, diagnostics depends on graph and static analysis, and graph uses static evidence types. The parser pins TypeScript 5.9.3 at runtime. Existing Commander and Git ignore dependencies remain pinned. Frozen install was checked against the lockfile's SHA-256 hash.

A targeted credential pattern scan of changed and untracked files found two synthetic URL credential examples in tests, both under the reserved `example.test` domain. No production credential was identified by that limited review. This check cannot establish that arbitrary input repositories or exported artifacts contain no secrets.

The reviewed production pipeline performs read-only target inspection. It supplies text to the TypeScript parser without a target compiler filesystem host, resolves from retained inventory, and does not run target code or dependency tooling. The reader rejects linked entries, rechecks file identity, and caps reads. Filesystem replacement races, hard links, and mount points remain outside a complete containment guarantee. Cancellation is cooperative and cannot preempt an active synchronous parser call.

## ADRs and documented limits

- [ADR 0005](../adr/0005-static-analysis-boundary.md) remains proposed. The pinned parser, bounded reader, and inventory-only resolution match the implementation. The verified alias-provenance gap limits lexical inference.
- [ADR 0006](../adr/0006-graph-and-diagnostic-evidence.md) remains proposed. The graph uses adjacency indexes, validation, stable evidence references, and deterministic rules. The verified snapshot ownership gap remains open.
- Resolution supports selected root TypeScript aliases and workspace manifest patterns. It does not model full compiler resolution, package export maps, or every pnpm workspace declaration. Git ignore support omits the index and external exclude sources. HTTP comparisons do not establish runtime routing.
- Windows junction behavior has fixture coverage. Linux execution, POSIX symlink behavior, and hosted CI remain unverified. The worktree has no Git remote.

## Verification

On Windows x64 with Node.js 22.16.0 and pnpm 12.26.0, frozen install, build, typecheck, lint, format check, tests, coverage, and `git diff --check` passed. Frozen install left the lockfile hash unchanged. Tests and coverage each passed **53 tests across 12 files**. V8 reported **87.01% statements, 82.25% branches, 91.75% functions, and 90.62% lines**.

`node tools/verify-intelligence.mjs` completed all five targets and parsed JSON from scan, graph, and diagnose. The verifier ran the compiled CLI and checked finding and graph consistency across commands.

| Target             | Parsed files | Nodes / edges | Findings |
| ------------------ | -----------: | ------------- | -------: |
| StackSentry        |           41 | 251 / 403     |        0 |
| Valid fixture      |            2 | 6 / 6         |        0 |
| Broken fixture     |            2 | 3 / 4         |        2 |
| Monorepo fixture   |            2 | 6 / 9         |        1 |
| Full-stack fixture |            3 | 18 / 21       |        3 |

## Benchmark rerun

`node tools/benchmark-intelligence.mjs` passed on the same Windows host with an AMD Ryzen 7 7435HS. Times are milliseconds from a single run per generated workload. The table shows integrated stage times plus a separately timed cycle query. Fixture creation is excluded. RSS is the process high-water mark and accumulates across workloads. These figures characterize this run and do not establish release performance targets.

| Workload                     | Parsed | Discovery | Profile stage | Static analysis | Graph | Cycle query | Diagnostics |   Total | Peak RSS KiB |
| ---------------------------- | -----: | --------: | ------------: | --------------: | ----: | ----------: | ----------: | ------: | -----------: |
| 100 files                    |    100 |       9.8 |           0.1 |           136.7 |   2.2 |         0.1 |         1.9 |   150.9 |      109,112 |
| 1,000 chained files          |  1,000 |      78.8 |           1.1 |         1,353.7 |  19.2 |         3.1 |        12.0 | 1,465.3 |      118,684 |
| 10,000 files                 |  2,000 |     842.8 |           4.9 |         2,847.4 |  19.5 |         2.7 |         8.3 | 3,723.4 |      155,212 |
| 40 nested levels             |    100 |      58.5 |           0.2 |           530.9 |   2.0 |         0.1 |         1.0 |   592.6 |      155,212 |
| 100 files and 10,000 ignored |    100 |       7.5 |           0.1 |           148.0 |   0.7 |         0.0 |         0.4 |   156.8 |      155,212 |

The 10,000-file result was deliberately partial at the 2,000-source analysis limit. Discovery retained all 10,000 files. All other benchmark scans completed.

## Recommended next milestone

Verify the full suite and fixture verifier on Linux using Node 22 and the pinned pnpm version. Confirm POSIX symlink and no-follow behavior, path normalization, and JSON stdout separation. Close the checkpoint findings before broadening graph use or sharing generated reports. Review ADRs 0005 and 0006 with the owner.
