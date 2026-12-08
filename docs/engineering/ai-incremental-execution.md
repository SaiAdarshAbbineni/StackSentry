# SS-INTELLIGENCE-NEXT-001

The baseline is commit `0ec4f47` and a clean working tree. The GitHub connector returned 404 for this commit's push workflow runs. Local verification and hosted verification are recorded independently.

| Task     | Phase | Dependency | Acceptance                                                     | Status                                    |
| -------- | ----- | ---------- | -------------------------------------------------------------- | ----------------------------------------- |
| M7.01    | 1     | Baseline   | Document retrieval, scope, and trust boundaries                | Designed                                  |
| M7.02    | 2     | M7.01      | Verify provider protocols, implement bounded adapters and mock | Mock and simulated HTTP verified          |
| M7.03–05 | 3–5   | M7.02      | Scoped tools, deterministic retrieval, privacy tests           | Verified with controlled snapshots        |
| M7.06–07 | 6–7   | M7.03–05   | Bounded investigations and validated citations                 | Single-pass workflow verified             |
| M7.08–10 | 8–10  | M7.06–07   | Authenticated API, dashboard, and mock evaluation              | API, mock evaluation and Chrome verified  |
| M8.11–15 | 11–15 | M7.08–10   | Content-keyed reuse and full-scan equivalence                  | In-process core implementation verified   |
| M8.16–18 | 16–18 | M8.11–15   | Opt-in watcher, bounded change handling, durable scheduling    | Pending                                   |
| M8.19–21 | 19–21 | M8.16–18   | Safe snapshot diffs, API, and dashboard                        | Pending                                   |
| M8.22–25 | 22–25 | M8.19–21   | Benchmarks, review, walkthroughs, and final verification       | Verified checkpoint for implemented scope |

## Execution decisions

Keep AI downstream of the validated SQLite snapshot and deterministic graph engine. The provider receives projected rows with opaque reference handles and the user's question. External processing requires startup opt-in and a single-use approval for the previewed payload. The initial algorithm uses deterministic retrieval and a single model request. Model-initiated tools and multi-turn conversations are pending.

## Verification

The existing Windows baseline passed frozen install, build, typecheck, lint, all 70 tests, and the intelligence, platform, and API verifiers. The baseline self-scan reported 525 nodes and 807 edges while the design documents were present. The baseline format check found a generated local agent-runtime file. The [Prettier ignore file](../../.prettierignore) now excludes that generated directory.

The checkpoint uses Windows 11, Node 22.16.0 and pnpm 12.26.0. Provider tests use a deterministic mock or injected HTTP responses. No live local or hosted model was called. Differential tests compare completed full and incremental scans through content edits with preserved timestamps, target additions and deletions, rename, manifest edits, TypeScript alias changes, and Git ignore changes. They compare module observations and resolutions, stage statuses, graph, findings, warnings, and evidence.

Frozen install, build, typecheck, lint, format check, `pnpm test`, and `pnpm test:coverage` passed on Windows. Both Vitest commands ran 95 tests across 19 files. Coverage measured 70.10% statements, 66.42% branches, 57.01% functions, and 72.12% lines. The compiled CLI, worker persistence and loopback API verifiers passed. Playwright used Chrome 158.0.8127.108 to verify the existing dashboard workflow and open a finding cited by a mock investigation. The first full self-scan identified a type-only cycle introduced by the cache contract. After moving the independent contract to the analysis types, the self-scan completed with 615 nodes, 950 relationships, and zero findings.

Frozen install and all 95 tests also passed from an isolated Linux filesystem on Ubuntu 26.04 WSL2 with native Node 22.16.0 and pnpm 12.26.0. Coverage and browser verification ran on Windows.

## Incremental benchmarks

Run `node tools/benchmark-incremental.mjs 100 3` after building. The Windows test ran three repetitions at each size on an AMD Ryzen 7 7435HS with 15.8 GiB system memory. All scans completed. Cells report median elapsed milliseconds, followed by the observed range. The 2,000-file addition replaced a file at the source-count ceiling. These runs used a single process with synthetic files, and per-scan memory use was not measured.

| Scenario               |           100 files |            1,000 files |            2,000 files |
| ---------------------- | ------------------: | ---------------------: | ---------------------: |
| Full                   | 155.9 (151.4–197.0) | 1436.5 (1270.8–1471.8) | 3587.5 (3111.7–4850.7) |
| Cold incremental       | 145.0 (141.1–201.1) | 1279.9 (1268.0–1564.8) | 3555.6 (3031.2–4099.6) |
| Warm unchanged         | 129.3 (127.1–141.8) | 1155.8 (1104.3–1410.6) | 2982.3 (2960.4–3440.5) |
| One source edit        | 135.7 (121.6–141.5) | 1161.2 (1139.0–1236.4) | 4146.6 (3165.4–4621.9) |
| Five source edits      | 127.5 (124.4–145.7) | 1217.2 (1195.6–1830.5) | 3642.7 (3477.7–4418.7) |
| Addition               | 133.5 (125.3–143.6) | 1181.5 (1127.5–2050.1) | 3357.5 (3072.9–3497.8) |
| Deletion               | 134.2 (122.2–135.1) | 1204.6 (1185.0–1946.2) | 3141.4 (2774.7–3186.8) |
| Manifest edit          | 130.4 (124.4–135.9) | 1189.2 (1137.6–1916.6) | 3100.4 (2845.9–3157.6) |
| TypeScript config edit | 131.1 (126.8–137.6) | 1174.5 (1114.8–1863.4) | 3046.9 (2775.1–4716.6) |
| Git ignore edit        | 134.5 (134.0–136.7) | 1181.2 (1154.8–1192.6) | 2999.8 (2662.4–3138.2) |

Warm unchanged scans reused all source observations. The warm 2,000-file medians were 190.6 ms discovery, 19.92 ms hashing, 107.46 ms cache lookup including cloning, 26.9 ms graph construction and 10.8 ms diagnostics. Cold incremental parsing and extraction took 200.94 ms median at that size. Reads, resolution, and other stages still run on a hit. A single-edit run at 2,000 files had a higher median than the full-scan run despite 1,999 hits.

## Resume

The earlier checkpoint's remaining implementation continued under SS-INTELLIGENCE-NEXT-002 below.

## SS-INTELLIGENCE-NEXT-002

| Steps    | Checkpoint                                                                                                                                                                                                                                                 |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–2      | Audited the dirty working tree from NEXT-001. Frozen install, build and typecheck passed in the opening run. Lint ran after work on the new build had started, so the final checks are the authoritative result for NEXT-002.                              |
| 3–5      | Retained worker slots own bounded in-memory extraction caches. The full mode refreshes them. Incremental mode always rereads and hashes inputs. The production verifier checks warm hits, reuse isolation on reassignment and cold fallback after restart. |
| 6–8      | Opt-in native directory monitoring coalesces hints, reconciles lost events, and schedules the existing durable queue. A restart begins with monitoring stopped.                                                                                            |
| 9, 12–13 | Authenticated snapshot comparison and monitoring controls are available in the dashboard. Partial results produce no resolution claims.                                                                                                                    |
| 10–11    | Local models can request bounded read-only tools. Conversations are tied to one scan and retain at most three previous questions. Hosted turns each require their own exact disclosure approval.                                                           |
| 14–18    | Mock, native watcher, differential and workflow tests cover the implemented paths. Live provider interoperability remains unverified.                                                                                                                      |

### Production worker measurements

The command is `node tools/benchmark-incremental.mjs 2000 3 --worker`. Tests used Windows 11, Node 22.16.0, pnpm 12.26.0, generated TypeScript import chains, and a fresh worker and database per repetition. All scans completed. Figures are median elapsed milliseconds from job submission through persisted snapshot retrieval. Parentheses show the range across three repetitions.

| Scenario after the reader change |               100 files |               1,000 files |               2,000 files |
| -------------------------------- | ----------------------: | ------------------------: | ------------------------: |
| Cold full                        | 871.15 (849.80–1341.09) | 2672.45 (2036.73–3321.37) | 3107.81 (3027.64–3288.54) |
| Warm unchanged                   |  285.21 (230.84–376.90) | 1529.44 (1269.95–2426.59) | 2362.94 (2181.21–2545.43) |
| Single edit                      |  270.64 (240.80–360.44) | 1607.09 (1171.28–2240.34) | 2276.81 (2208.78–2446.19) |

Before the reader change, the 2,000-file warm median was 3099.57 ms and the single-edit median was 2687.74 ms. A warm scan spent 2584.06 ms in safe reads, 109.25 ms in cache lookup and cloning, and 16.91 ms in the snapshot projection and size-check serialization. Safe reads were the largest measured cost. The reader now allocates for the verified opened size and checks that the file still has that size after reading. Hashing, path checks and opened-file validation remain in place.

After the reader change, the 2,000-file warm run reused all source observations. The safe-read median was 1869.96 ms, hashing was 20.65 ms, and cache lookup including cloning was 81.31 ms with 0.74 ms in hash and version validation. Resolution was 21.39 ms, graph construction 26.1 ms, diagnostics 10.6 ms, and projection and serialization 12.19 ms. The cold full scan spent 162.78 ms in AST parsing and 67.33 ms traversing and extracting. Warm process-wide RSS was 205.76 MiB. Worker startup, dispatch, persistence and result retrieval are included in the separate elapsed figures. Garbage collection was not isolated.

The optimized 100- and 1,000-file warm runs were slower than their earlier measured medians. Runs overlapped verification activity and elapsed times vary. The measurements support the read bottleneck and the reduction in per-file allocation. They do not establish a general speedup. The verifier also measures multiple edits, addition, deletion, manifest, TypeScript configuration and Git ignore edits. At 2,000 files, addition replaces one file to stay within the source ceiling.

| Other 2,000-file scenarios    |    Median and range in ms | Reused |
| ----------------------------- | ------------------------: | -----: |
| Five source edits             | 2263.40 (2187.41–2627.02) |   1995 |
| Addition at cap               | 2152.24 (2148.38–2303.56) |   1999 |
| Deletion                      | 2292.71 (2216.34–2411.66) |   1999 |
| Manifest edit                 | 2212.32 (2207.33–2418.84) |   1999 |
| TypeScript configuration edit | 2183.89 (2135.85–2183.92) |   1999 |
| Git ignore edit               | 2223.57 (2203.16–2234.59) |   1998 |

### Remaining verification

Windows frozen install, build, typecheck, lint and formatting passed. Windows `pnpm test` and `pnpm test:coverage` passed 104 tests across 20 files. Coverage was 68.69% statements, 64.72% branches, 55.91% functions and 70.73% lines. The compiled intelligence, platform and API verifiers passed. The self-scan completed with 658 nodes, 1,023 relationships and zero findings. The Windows Chrome browser verifier confirmed full and incremental semantic equivalence for the fixture, positive worker reuse, native monitoring and a subsequent changed snapshot, snapshot comparison, model tool activity, a mock follow-up and history after restart.

Ubuntu WSL with native Node 22.16.0 and pnpm 12.26.0 passed frozen install and the 104-test suite including native watcher behavior. The WSL compiled platform and API verifiers passed in the preceding build. Browser verification ran on Windows.

Live model compatibility requires an authorized endpoint and controlled payload. Monitoring runs only for the current service session, native delivery can miss events, and snapshot comparison cannot establish identity through a rename. Worker caches and user questions remain transient. See [monitoring and comparison](monitoring-and-comparison-walkthrough.md) and the [threat model](../security/local-platform-threat-model.md).
