# SS-ARCHITECTURE-001

The starting commit is `be178e3`. The initial working tree was clean. The baseline Windows suite passed 104 tests in 20 files. The [hosted baseline run](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48051413425) passed on Ubuntu and failed two Windows monitoring tests while waiting for the first fake worker event. The Windows API suite passed locally on the hosted Node version, 22.23.5. The hosted failure remains open.

| Gate                                    | Dependency | Delivered scope                                                                                                         |
| --------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| 1. Baseline                             | M8         | Windows checks, compiled workflows, hosted baseline inspection                                                          |
| 2–3. Model and hierarchy                | 1          | Versioned system projection, parent links, retained detailed graph, evidence-backed collapsed dependencies              |
| 4–8. Infrastructure and configuration   | 2          | Bounded Dockerfile and standalone Compose observations, opt-in module contracts, static loopback HTTP associations      |
| 9–12. Findings, policies and evaluation | 4–8        | Two Compose rules, exact package policy, missing environment name, labeled outcomes, bounded investigation context      |
| 13–17. Integration                      | 9–12       | Warm scan recomputation, optional snapshot field, authenticated API, system dashboard, bounded AI context               |
| 18–23. Verification                     | 13–17      | Self-scan and controlled fixtures, sampled timings, security regressions, documented limits, compiled CI verifier steps |

## Scope and open gates

- [ADR 0014](../adr/0014-system-architecture-layer.md) proposes the separately versioned system layer, bounded YAML parsing, exact JSON policy contracts, and snapshot compatibility behavior. It requires owner approval.
- The parser reads up to 32 discovered infrastructure files at 64 KiB per file. Compose accepts a single document with a 36-level and 12,000-token syntax bound. The model retains up to 12,000 entities, 16,000 relationships, 16,000 location records and 256 findings.
- Compose diagnostics require a supported standalone file. Overlay precedence, host-network semantics, aliases, substitutions, and automatic deployment selection remain open. An Express listener, Vite proxy declaration, or image reference cannot establish a running service. Application-to-container port mismatches, frontend origin mismatches, service host mismatches, and new cross-application endpoint mismatch rules are deferred until there is stronger association evidence.
- Broader policy types and owner-reviewed findings on external repositories remain open. The labeled verifier measures controlled cases. The self-scan exercises an authorized real repository without establishing real-world diagnostic accuracy.
- Browser verification runs locally with Chrome. The workflow adds the compiled verifiers to the existing Windows and Ubuntu jobs. A hosted run of the M9 working tree remains unverified.
- The redacted scan output projects fixed statuses and counts. Full local output, persisted history, filesystem replacement races, worker isolation and live-provider behavior remain in the [technical debt register](technical-debt.md).

## Reproducing verification

Run `pnpm install --frozen-lockfile`, then `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` and `pnpm test:coverage`. After building, run the intelligence, platform, local API and system verifiers in `tools`. Set `STACKSENTRY_BROWSER_CHANNEL=chrome` for `pnpm test:browser` when installed Chrome is the intended browser. See [the owner walkthrough](system-intelligence-walkthrough.md) for the evidence flow.

At the next checkpoint, compare the same labeled inputs and supported scope before using the measurements as a regression baseline. Recheck hosted Windows monitoring and the M9 CI steps on the next authorized remote run.

## Verification results

| Environment                            | Observed checks                                                                                                                                                                                                         |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows 11, Node 22.16.0, pnpm 12.26.0 | Frozen install, build, typecheck, lint, format, 113 tests in 21 files, coverage, all four compiled verifiers, and Chrome dashboard verifier passed                                                                      |
| Ubuntu WSL, Node 22.16.0, pnpm 12.26.0 | Frozen install, build, typecheck, lint, format, 113 tests in 21 files, and the four compiled verifiers passed on the Linux copy. The final package-policy CLI fixture was added after the copy and verified on Windows. |

Windows coverage was 68.12% statements, 63.87% branches, 52.78% functions, and 70.24% lines. Browser coverage included navigation from a Compose finding to its source evidence and the existing history, incremental scan, and mock investigation flows. Linux browser and coverage runs were outside the local verification. The stable Windows StackSentry self-scan completed with 742 detailed nodes, 1,158 detailed edges, 742 system entities, 1,187 system relationships and no findings. The controlled intelligence verifier also covered valid source, broken imports and cycles, a workspace and a full-stack fixture. Third-party repositories and live model calls were outside this evaluation.

### Labeled system findings

| Rule                                      |  TP |  FP |  FN |  TN | Unsupported | Precision | Recall |
| ----------------------------------------- | --: | --: | --: | --: | ----------: | --------: | -----: |
| `compose-undefined-service`               |   1 |   0 |   0 |   3 |           3 |       1/1 |    1/1 |
| `compose-published-port-overlap`          |   1 |   0 |   0 |   3 |           3 |       1/1 |    1/1 |
| `configuration-contract-missing-variable` |   1 |   0 |   0 |   1 |           1 |       1/1 |    1/1 |
| `policy-forbidden-package-dependency`     |   1 |   0 |   0 |   1 |           1 |       1/1 |    1/1 |

The four rules use 7 Compose, 3 environment-contract, and 3 package-policy cases. Each positive finding had valid stored evidence references. Unsupported cases were excluded from accuracy denominators. The small fixture set does not establish general accuracy.

### Sample performance

Windows measurements used a Ryzen 7 7435HS and 15.8 GiB usable memory. The system verifier ran seven Compose fixtures three times each, including three partial cases per repetition. The table reports elapsed milliseconds from the same Windows run.

| Operation                                            | Median | Minimum | Maximum |
| ---------------------------------------------------- | -----: | ------: | ------: |
| Whole scan                                           |   6.30 |    2.40 |   32.30 |
| Infrastructure extraction                            |   3.51 |   <0.01 |   20.44 |
| Graph stage, including infrastructure and projection |   3.60 |   <0.01 |   23.80 |
| System projection, including communication and rules |   0.06 |    0.01 |    1.91 |
| SQLite snapshot read, 7 samples                      |   0.27 |    0.20 |    0.40 |
| Snapshot JSON serialization, 7 samples               |   0.04 |    0.04 |    0.04 |
| In-process system API retrieval, 7 samples           |   1.38 |    1.20 |   77.71 |

The persisted fixture was 7,545 bytes. Its full worker job finished in 567 ms and the verifier process reported 153.5 MiB RSS. In the separate completed 100-file worker workload, the median of three full runs was 645 ms wall time, including 5.6 ms in the graph stage and 1.12 ms serializing the snapshot. In one Chrome run the system view appeared in 57 ms, infrastructure drill-down took 49 ms, and finding context appeared in 28 ms. The detailed graph canvas attached in 851 ms in the first fixture and 895 ms in the larger browser fixture. These are elapsed checkpoints, with no separate timings for rule execution or layout and no equivalent M8 samples for a regression claim.
