# SS-ARCHITECTURE-002

The base commit is `be178e3`. The working tree already contains the M9 system projection, Dockerfile and Compose extraction, four rules and platform integration from [SS-ARCHITECTURE-001](architecture-intelligence-execution.md). Preserve that working tree and use it as the performance baseline.

| Gate                         | Acceptance                                                                                              | State                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Baseline                     | Frozen install, build, typecheck, lint, formatting, 113 tests and compiled system verifier              | Verified on Windows                   |
| Monitoring                   | Reproduce a startup failure mode, retain native readiness and event assertions                          | Implemented                           |
| Deployment                   | Select one standalone Compose file and record explicit service bindings, scoped networking and evidence | Implemented                           |
| Diagnostics                  | Require supporting declarations and AST evidence and suppress unsupported cases                         | Implemented                           |
| Evaluation and demonstration | Prelabel fixtures, review three public codebases and verify full/incremental equivalence                | Verified locally                      |
| Release verification         | Compare equivalent workloads, run both local platforms and Chrome and record hosted gates               | Locally verified. Hosted run pending. |

Both [hosted Windows annotations](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48051413425/job/147425792772) occurred while waiting for the first fake worker. The native and injected watcher tests failed at the same pipeline stage. Local focused tests passed with Node 22.23.5 before implementation. The hosted cause has not been reproduced.

Resume from the first unverified gate. Keep target code, deployment commands and environment values outside the analysis boundary. Keep new decisions proposed until the owner approves them.

## Monitoring investigation

Both tests were waiting for scheduler startup, so their shared failure precedes native change delivery and subsequent debouncing. The API registered the monitor synchronously, then startup waited on an unreferenced timer and directory discovery. A failure to register watchers prevented the authorized initial scan and was surfaced only as degraded status. The injected test reproduces this implementation flaw by throwing while registering a watch listener. It does not establish that this was the hosted failure. The original two tests passed locally on the pinned hosted Node version before the correction.

`RepositoryMonitoring` now starts reconciliation immediately, preserves degraded watch health when it can still submit an authorized scan, closes partially acquired handles and drops callbacks from retired watcher sets. The controlled test uses a virtual clock and injected discovery and watch events. The native integration waits on the public health and running-scan state before changing files. Timeout values and CI retry behavior were left as configured.

## Diagnostic evaluation and demonstration

The labels were defined in [the dataset](../../tools/deployment-evaluation.mjs) before evaluating it. The per-rule scopes overlap conceptually, but each of the 66 cases is assigned one primary rule. `node tools/verify-system.mjs` additionally runs the earlier 13 system cases. The new dataset is a development and regression set without an independently held-out partition.

| Rule                                       | Positive | Negative | Ambiguous | Unsupported |  TP |  FP |  FN |  TN | Valid evidence | Precision | Recall |
| ------------------------------------------ | -------: | -------: | --------: | ----------: | --: | --: | --: | --: | -------------: | --------: | -----: |
| `compose-application-target-port-mismatch` |        5 |        3 |         3 |          10 |   5 |   0 |   0 |   3 |            5/5 |       5/5 |    5/5 |
| `deployment-origin-mismatch`               |        5 |        4 |         1 |           5 |   5 |   0 |   0 |   4 |            5/5 |       5/5 |    5/5 |
| `deployment-service-hostname-mismatch`     |        3 |        4 |         1 |           7 |   3 |   0 |   0 |   4 |            3/3 |       3/3 |    3/3 |
| `deployment-api-contract-mismatch`         |        3 |        4 |         0 |           8 |   3 |   0 |   0 |   4 |            3/3 |       3/3 |    3/3 |

None of the ambiguous or unsupported cases produced its scoped advisory. Precision divides true positives by detections. Recall divides true positives by labeled positives. The verifier checks that cited IDs exist in the snapshot evidence catalogs. These fixture results cannot establish general real-world accuracy.

The [demonstration](../../tools/fixtures/system-demo/README.md) projects two explicit bindings, 26 system entities and a declared communication relationship. A container-target edit produced one advisory with six evidence references. Warm and full projections matched with three reused source modules. An authenticated query resolved the evidence and impact context. SQLite comparison reported one added advisory, one removal after restoring the mapping, and withheld system changes for a partial follow-up.

## Public source review

All three sources were downloaded at pinned revisions and scanned locally as read-only data. The Compose and monorepo samples are the specified upstream subdirectories. No target dependencies, code or containers were run. The repositories supplied no explicit StackSentry deployment contracts, so the review exercises existing extraction rather than assuming a service or communication pairing.

| Source and scope                                                                                                                                                     | System state | Files / parsed | Detailed nodes / edges |   Time |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | -------------: | ---------------------: | -----: |
| [TakeNote](https://github.com/taniarascia/takenote/tree/e0eddbb9a21ae4cf4c4c7c183f29cfd666e08331), whole repo                                                        | Complete     |      178 / 120 |            577 / 1,103 | 758 ms |
| [Docker Awesome Compose](https://github.com/docker/awesome-compose/tree/2fee7d3e736cd8a6576bdbc8ac8b85508b5f5959/react-express-mysql), React/Express/MariaDB example | Partial      |        40 / 12 |                70 / 88 |  93 ms |
| [Turborepo](https://github.com/vercel/turborepo/tree/3af5e977a3d47d357e170a3413dadc1d1e2898a3/examples/basic), Basic example                                         | Complete     |        64 / 15 |               68 / 116 |  83 ms |

- TakeNote yielded one package and one Docker stage. Inspection showed the Express instance is returned from an initializer in another module, so the listener in the server entry could not be tied to the factory. The two existing static import cycles matched source dependencies, including one through type usage expressed with ordinary import syntax. Neither proves a runtime cycle.
- The Compose example yielded frontend, backend and database services. The frontend published 3000 and the backend published 80 and two debug ports. The database had no published port. Both Dockerfiles use heredoc instructions outside the supported subset. No system findings were recorded.
- The Turborepo sample yielded the root, web and docs apps, and three shared workspace packages. The graph linked both web and docs to `@repo/ui`, as confirmed by the manifests and imports. No runtime app boundaries, deployment links or findings were inferred.

## Remaining scope

[ADR 0015](../adr/0015-explicit-deployment-contracts.md) and [ADR 0014](../adr/0014-system-architecture-layer.md) remain proposed. Automatic strong application identity, Compose merge and interpolation semantics, proxy rewriting, DNS behavior, host-server execution context and framework dynamic routing remain outside the supported rules. The prior [security debt](technical-debt.md) still applies. Run the hosted Windows and Ubuntu jobs after the owner commits and pushes the reviewed checkpoint. Confirm the Windows monitoring regression tests on the affected runner before closing the hosted gate.

## Local release verification

Windows 11 and Ubuntu WSL both used Node **22.23.5** and pnpm **12.26.0**. Both passed frozen installation, build, type checking, lint, formatting, all **115 tests in 21 files**, coverage, and all five compiled verifiers. Coverage was **65.25% statements**, **60.03% branches**, **50.49% functions**, and **67.28% lines** on both platforms. The three focused monitoring tests passed **10 consecutive runs per platform**. This covers native startup, event delivery and pause/resume, clock-controlled overflow and retired watcher events, and recovery from a failed watch registration.

The compiled system verifier checked historical compatibility. The deployment verifier checked full and incremental equivalence, authorized lookup and finding comparison. Chrome **158.0.8127.108** on Windows verified selected Compose bindings, source evidence, monitored changes, mock investigation, and persisted history after restart. The browser verifier now opens the known completed scan by ID after disabling monitoring and restarting the server. A more recent job may have been interrupted by the restart. Browser verification was run on Windows. The screenshot is in the ignored local path `tmp/m9-deployment.png`.

The Ubuntu and Windows hosted job definitions retain the existing pinned actions, frozen lockfile install and checks. They now also run the compiled deployment verifier. No new runtime dependencies were required for this hardening pass. The changed workflow still needs a hosted run.

## Performance

The benchmarks used Windows, Node 22.16.0, a Ryzen 7 7435HS and 15.8 GiB of usable memory. All samples completed. The three-source fixture control removed the deployment opt-in on both revisions so the comparison uses equivalent supported input. The selected workload was measured separately on the hardening revision. Values are milliseconds, median [minimum–maximum].

| Three-source workload, nine samples |           M9 control |    Hardening control | Hardening with selection |
| ----------------------------------- | -------------------: | -------------------: | -----------------------: |
| Full scan                           |    21.6 [19.0–156.1] |    24.4 [22.6–121.0] |         23.0 [21.0–72.1] |
| Warm scan                           |     18.4 [17.2–25.2] |     22.5 [19.5–26.7] |         21.9 [21.2–25.6] |
| Full source stage                   |       6.0 [4.8–60.8] |       7.1 [5.9–58.9] |           6.3 [5.3–26.2] |
| Full infrastructure extraction      | 3.082 [2.573–31.385] | 3.544 [3.041–29.205] |     3.439 [2.869–16.258] |
| Full system projection              |  0.111 [0.101–1.079] |  0.173 [0.133–1.106] |      0.207 [0.168–2.279] |

The system projection timer includes association, communication and rule execution together. The first after-change control measured 33.8 ms full and 30.0 ms warm, compared with 24.4 ms and 22.5 ms in the follow-up. The small fixture and run-to-run variation limit interpretation.

| 100-source worker workload, three samples |               M9 | First hardening run | Hardening follow-up |
| ----------------------------------------- | ---------------: | ------------------: | ------------------: |
| Full job wall time                        |    749 [735–814] |       815 [795–961] |   1,263 [765–1,332] |
| Warm unchanged wall time                  |    198 [182–227] |       221 [209–230] |       274 [166–282] |
| Single-edit wall time                     |    186 [181–205] |       198 [192–212] |       276 [164–331] |
| Full snapshot serialization               | 1.32 [1.20–1.58] |    1.34 [1.34–1.98] |    2.04 [1.31–2.66] |

The worker reused 100 observations when unchanged and 99 after a single edit. Full wall time rose, and the largest differences appeared in source reads and combined worker startup and storage rather than in snapshot serialization. The follow-up also showed similar variation in the warm workload, where extraction performs no AST parse. These runs did not isolate a cause. The worker performance check should be repeated on the same quiet runner before attributing the increase to the deployment changes.

Reproduce with `node tools/benchmark-deployment.mjs`, `node tools/benchmark-deployment.mjs --selected`, and `node tools/benchmark-incremental.mjs 100 3 --worker` after building.

## SS-M9-FINAL-GATE

[Run 48979906364](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48979906364) ran against `bd9d3bfb8b426c6f24fb7974baf1c4930a43cb95` on main, matching the clean local checkout and the workflow at that commit. Both job logs identify the revision. Hosted Ubuntu passed 115 tests in 21 files, the build and all five compiled verifiers. Hosted Windows ran 115 tests and failed one. The test named “native monitoring coalesces changes during a scan and reconciles after pause” observed degraded watch health at the initial readiness check. The injected overflow and registration failure tests passed. The Windows job never ran the build or verifiers. [Windows log](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48979906364/job/150650080791) · [Ubuntu log](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48979906364/job/150650081114)

The hosted failure happened before fixture writes and the coalescing assertion. The log did not identify whether inventory, canonical path verification, watch registration, or asynchronous native events degraded health. The job used the Windows Server 2025 image and checked out on D:. The image's transition to ReFS makes the filesystem a lead, but the test's actual temporary volume and failing operation were absent from the log. [Runner image notes](https://github.com/actions/runner-images/blob/main/images/windows/Windows2025-VS2026-Readme.md)

The working-tree correction keeps the verified root and successful watches when a child watch fails. It retains degraded health, keeps the initial scan and reports a path-free phase and error code. A regression test checks actual notification delivery through the retained root callback. The native test still requires healthy monitoring and real file events. A Windows diagnostic now reports the test temp drive's filesystem after a failed test step. The follow-up needs a hosted run. The exact cause of the native failure remains open.

### Coverage review

The clean revision passed all 115 tests and five compiled verifiers locally. The Windows V8 report showed 67.28% lines overall, 0% for the deployment model and System dashboard and 15.38% for the System API. The compiled deployment verifier covers 66 labeled cases and the persisted workflow, and Chrome covers dashboard interaction. Those runs are outside V8's report. Prioritize malformed deployment contracts, storage reference rejection, snapshot-scoped authorization and paging, browser error states, and deployment evidence in external model disclosure tests.

The local correction passed frozen install, build, typecheck, lint, formatting, **116 tests in 21 files**, and all five compiled verifiers on Windows and Ubuntu WSL, using Node 22.23.5 and pnpm 12.26.0. Chrome verification also passed on Windows. The corrected suite includes all 115 original tests and one new watch regression. Both coverage runs reported **65.34% statements**, **60.14% branches**, **50.54% functions**, and **67.39% lines**. The local Windows disk is NTFS, so the local result cannot establish the cause on the hosted filesystem. The follow-up remains uncommitted.

### Worker latency follow-up

Two batches of eight equivalent 100-source worker workloads ran on Windows with Node 22.23.5. Each batch used the same fixture generator and received a fresh scheduler and database per repetition. Values are median milliseconds [minimum–maximum]. First progress includes queueing, worker startup or reuse and delivery of the first real scan event. Analysis is the static stage less source reads. SQLite finish includes snapshot validation, encoding and the transaction. Snapshot read measures local retrieval separately. Phase ranges and medians are independent and can overlap.

| Measurement                                 |             Batch 1 |             Batch 2 |
| ------------------------------------------- | ------------------: | ------------------: |
| Full wall time                              | 1,106 [1,009–1,964] |     869 [794–1,020] |
| Full submit to first scan progress          |       649 [603–706] |       487 [462–620] |
| Full source reads                           |     307 [280–1,125] |       257 [217–300] |
| Full static analysis excluding source reads |          71 [63–90] |          58 [52–66] |
| Full SQLite finish                          | 13.25 [10.10–23.73] |  11.35 [8.86–19.43] |
| Full SQLite snapshot read                   |    2.84 [1.90–3.89] |    2.05 [1.68–3.19] |
| Warm unchanged wall time                    |       241 [212–308] |       193 [159–231] |
| Warm unchanged submit to first progress     | 13.80 [11.81–20.73] | 12.00 [10.58–12.86] |
| Warm unchanged source reads                 |       162 [142–215] |       129 [102–153] |
| Single-edit wall time                       |       231 [201–280] |       170 [163–198] |

Cold worker startup and source reads accounted for most of the observed variability, while SQLite finish and snapshot retrieval were much smaller. Warm runs reused 100 observations, and single-edit runs reused 99. The benchmark does not isolate operating-system scheduling, filesystem caching or security software as the source of the variance. To repeat, run `node tools/benchmark-incremental.mjs 100 8 --worker` after building.

### Owner decisions

[ADR 0014](../adr/0014-system-architecture-layer.md) needs approval for additive system schema and snapshot compatibility, bounded YAML parsing with the pinned dependency, and opt-in local policy contracts. [ADR 0015](../adr/0015-explicit-deployment-contracts.md) needs approval for standalone Compose selection, explicit service and communication bindings, closed-route assertions and advisory-only semantics. [ADR 0012](../adr/0012-retained-workers-and-monitoring.md) remains proposed for retained workers and bounded watcher reconciliation. The [ADR index](../adr/README.md) lists earlier proposals. A successful hosted run records verification and does not change any ADR's approval status.
