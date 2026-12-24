# M13 execution and M12 checkpoint

The pre-M13 copy included tracked and untracked source before edits. On Windows, Node 22.23.5 and pnpm 12.26.0 passed frozen installation, build, typecheck, lint, format check, 167 tests, coverage (63.39% statements, 58.45% branches, 49.58% functions, 65.31% lines), dashboard browser, five compiled verifiers, mock AI demo, three evaluator tests, runtime benchmark and remediation browser verification. No baseline failures. [Hosted run](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/51303392516) covers 2ff5fee only. Review the incoming M10–M12 changes separately and require new hosted jobs before release. [M12 scope](remediation-execution.md)

## Independent observations

The fixture expectations in tools/verify-advanced.mjs were written and run against the pre-M13 build before implementing the new resolver. The benchmark and oracle were added to that temporary copy solely for comparison. Each group compares sets of distinct expected targets, rule IDs or indexed module outcomes. The private subpath, computed import, definition-free forwarding cycle and dynamic route remain unsupported. The competing JS and TS files remain ambiguous. These cases earn no true positives. A resolved module in a circular barrel does not guarantee a resolved symbol.

| Group                                             | Baseline TP / FP / FN | M13 TP / FP / FN | M13 precision | M13 recall |
| ------------------------------------------------- | --------------------- | ---------------- | ------------- | ---------- |
| Module outcomes including missing relative import | 5 / 0 / 4             | 9 / 0 / 0        | 100%          | 100%       |
| Symbol targets                                    | 0 / 0 / 3             | 3 / 0 / 0        | 100%          | 100%       |
| Effective mounted endpoint                        | 0 / 0 / 1             | 1 / 0 / 0        | 100%          | 100%       |
| Model, reference and operation                    | 0 / 0 / 3             | 3 / 0 / 0        | 100%          | 100%       |
| Environment reference                             | 1 / 0 / 0             | 1 / 0 / 0        | 100%          | 100%       |
| Selected diagnostic rules                         | 1 / 0 / 1             | 2 / 0 / 0        | 100%          | 100%       |

This is a small synthetic corpus. The scores cannot estimate real project precision. The baseline comparison measures availability of equivalent outputs. It does not imply the earlier analyzer lacked declaration syntax. Indexed module outcomes include one expected UNRESOLVED response. Duplicate observations are not scored separately. Eight successive mutations covering source edits, rename, deletion, tsconfig, package exports, forwarding, mounts and schemas matched fresh scans for source modules, detailed edges, diagnostics, advanced rows, system relationships and findings.

The separate 66-case deployment suite reported the following diagnostic results. All scored groups had zero FP and FN. Ambiguity and unsupported labels here are the existing oracle's conservative categories.

| Rule                |  TP |  TN | Ambiguous | Unsupported |
| ------------------- | --: | --: | --------: | ----------: |
| Compose target port |   5 |   3 |         3 |          10 |
| Client origin       |   5 |   4 |         1 |           5 |
| Service hostname    |   3 |   4 |         1 |           7 |
| HTTP contract       |   3 |   4 |         0 |           8 |

The isolated remediation verifier checked one supported positive transformation (4321:8123 to 4321:8899), exact approval, replay refusal, verification and rollback. It rejected changes to scope, digest and verification consent. The 11 positive non-port deployment findings were refused by the patch selector. The unsupported relative import correction remains advisory. No general repair accuracy or runtime success is inferred. See the [strategy review](../specifications/advanced-intelligence.md).

## Local model

Windows used the existing llama.cpp Meta-Llama-3.1-8B-Instruct Q4_K_S under llama-local. No download or paid inference. In the second advanced run Mongoose was cited in 25,450 ms, GET in 10,653 ms and the unsupported runtime authentication claim received insufficient evidence in 6,629 ms. These three cases used application-routed get_system_architecture. The invented R987 handle was rejected in 3 ms with no tool or model call. The checks measure citation presence and expected terms or abstention. They do not establish comprehensive reasoning or exact symbol attribution.

The live Chrome evaluation yielded eleven matches and two expected abstentions. The runtime suite matched all nine cases and the static remediation investigation completed in 28,550 ms. The live results predate the final removal of client paths from advanced rows. Those rows are outside the advanced model projection. The deterministic and browser suites ran again after that change.

## Security review

Both initial platform verifiers exposed a regression through the existing fixture-private-marker assertion. The new client projection had included a literal request path. It now stores client type, method, origin category and coordinates without the request path or origin string. Added coverage for absolute and relative requests. Server route templates and other local identifiers still warrant sensitive-data review. No authorization boundary changed. No new dependencies or SQLite schema changes. Git inspection found no generated artifacts or common private-key and provider-key signatures in the pending files. These checks cannot exclude all embedded secrets.

A second regression test demonstrated that the combined name list for two valid 64-key Compose environment maps could exceed the snapshot reader's string limit. The projection now omits oversized rows and marks itself partial. The test retained all 128 individual names. No storage validation was relaxed.

## Windows scale measurements

Run `node tools/benchmark-advanced.mjs` after building. Each process creates four separate temporary TypeScript projects. A named export travels down a linear chain and the first module imports from the last. Cold means empty extraction cache. Warm repeats the scan with the same cache and rereads the files. Neither resets the OS disk cache. Times are milliseconds. SQLite measures finishScan after projection and is separate from scan duration. Peak is process high-water RSS in MiB across sizes. Read, parse and resolution are static substages. Graph includes the system projection. Timings exclude fixture creation.

Final comparison with the incoming working copy on Node 22.23.5. The 5,000 and 10,000 file rows are **partial**, each analyzing 2,000 files. Warm runs reused all parsed files. The chain resolved at 100 and 1,000. On partial scans its target was unavailable and the result was unsupported.

| Version | Files         | Cache | Discovery | Read    | Parse | Resolve | Graph | Diagnostics | SQLite | Peak  | Scan    |
| ------- | ------------- | ----- | --------- | ------- | ----- | ------- | ----- | ----------- | ------ | ----- | ------- |
| Before  | 100           | cold  | 17.1      | 754.1   | 40.5  | 4.1     | 5.5   | 3.6         | 9.4    | 82.8  | 840.5   |
| M13     | 100           | cold  | 16.9      | 737.2   | 42.3  | 4.6     | 18.7  | 3.0         | 11.4   | 89.8  | 839.6   |
| Before  | 100           | warm  | 9.1       | 157.7   | 0.0   | 2.8     | 1.3   | 0.7         | 8.9    | 85.8  | 182.0   |
| M13     | 100           | warm  | 8.2       | 128.0   | 0.0   | 2.2     | 9.4   | 1.2         | 9.5    | 90.5  | 158.1   |
| Before  | 1000          | cold  | 69.5      | 6822.8  | 224.1 | 31.3    | 21.2  | 9.3         | 28.8   | 113.1 | 7294.0  |
| M13     | 1000          | cold  | 67.5      | 6871.3  | 231.6 | 32.2    | 48.1  | 7.2         | 34.6   | 125.8 | 7386.9  |
| Before  | 1000          | warm  | 62.1      | 1628.7  | 0.0   | 25.7    | 12.8  | 8.6         | 28.6   | 123.0 | 1835.4  |
| M13     | 1000          | warm  | 64.2      | 1986.3  | 0.0   | 33.4    | 36.0  | 5.7         | 34.0   | 132.1 | 2248.2  |
| Before  | 5000 partial  | cold  | 295.6     | 15853.0 | 389.9 | 55.9    | 26.1  | 11.9        | 34.5   | 140.9 | 16863.4 |
| M13     | 5000 partial  | cold  | 267.8     | 17016.0 | 426.6 | 64.5    | 65.5  | 18.1        | 55.3   | 156.3 | 18139.5 |
| Before  | 5000 partial  | warm  | 264.1     | 3417.7  | 0.0   | 53.1    | 43.8  | 10.2        | 60.7   | 154.1 | 3976.1  |
| M13     | 5000 partial  | warm  | 309.8     | 3411.8  | 0.0   | 58.7    | 96.0  | 11.8        | 67.6   | 172.6 | 4105.7  |
| Before  | 10000 partial | cold  | 599.7     | 13828.4 | 259.0 | 53.0    | 21.8  | 9.0         | 35.2   | 166.7 | 14986.3 |
| M13     | 10000 partial | cold  | 888.3     | 14756.3 | 291.7 | 66.9    | 65.9  | 11.3        | 62.6   | 189.1 | 16352.7 |
| Before  | 10000 partial | warm  | 498.8     | 2977.0  | 0.0   | 35.3    | 24.8  | 8.1         | 46.8   | 182.7 | 3711.1  |
| M13     | 10000 partial | warm  | 601.4     | 4475.7  | 0.0   | 60.2    | 68.5  | 6.8         | 54.0   | 205.1 | 5464.8  |

Two preliminary pairs ran in opposite order before the final field-length guard. All three pairs overlapped local quality checks, so cross-run totals are noisy. At 1,000 files, initial cold scans took 12101.3 and 7140.3 ms (before and M13). In reverse order M13 took 6971 ms including 6503.6 ms reading, and the baseline took 5004.9 ms including 4720.1 ms reading. The graph stage added work for symbol traversal, metrics and row construction. At 1,000 files the final cold system substage went from 10.0 to 35.3 ms. Reads dominate elapsed time even on cache hits. Measure isolated repeated runs with a fixed filesystem workload before setting budgets or attributing scan differences to a resolver change.

## Final local checks

Windows and Ubuntu WSL ran Node 22.23.5 with pnpm 12.26.0. Frozen installation, build, typecheck, lint, format check, test and test:coverage passed on both. Each ran 180 tests in 24 files, up from 167. Coverage was 65.53% statements, 60.79% branches, 52.02% functions and 67.67% lines. WSL used a fresh Linux filesystem copy. Windows used Chrome and WSL used Chromium. Hosted checks for this working tree remain outstanding.

The live model evaluation also predates the field-length guard. The model was not rerun for either final storage change. Live evaluation remains Windows-only.

Both platforms passed pnpm test:browser, the compiled intelligence, platform, local API, deployment, system and advanced verifiers, the runtime benchmark, verify-demo-browser.mjs --ai (offline), the three evaluate-investigation.test.mjs tests and verify-remediation.mjs --browser. The latter checked approval, rejection, interrupted transactions, foreign files and rollback.

Next, review ADR 0020, validate the corpus against authorized real projects and obtain hosted verification. M14 should start with redacted versioned CLI output and stable offline exit codes, including compatibility and hostile path fixtures.

## M13 change inventory

These 40 files differ from the incoming working tree, including the new benchmark harness. The Git diff also contains earlier uncommitted milestones.

```text
README.md
apps/dashboard/src/system-view.tsx
apps/server/src/system-view.ts
apps/server/test/api.test.ts
docs/adr/0020-advanced-static-observations.md
docs/adr/README.md
docs/architecture/advanced-intelligence.md
docs/architecture/overview.md
docs/engineering/advanced-intelligence-execution.md
docs/engineering/advanced-intelligence-walkthrough.md
docs/engineering/product-completion-roadmap.md
docs/engineering/project-status.md
docs/engineering/technical-debt.md
docs/security/local-platform-threat-model.md
docs/specifications/advanced-intelligence.md
packages/core/src/advanced.ts
packages/core/src/deployment-model.ts
packages/core/src/infrastructure.ts
packages/core/src/system-model.ts
packages/core/src/system-policy.ts
packages/core/src/system-types.ts
packages/core/test/advanced.test.ts
packages/diagnostics/src/rules.ts
packages/graph/src/index.ts
packages/investigation/src/investigate.ts
packages/investigation/src/system-context.ts
packages/investigation/test/investigate.test.ts
packages/static-analysis/src/extract.ts
packages/static-analysis/src/extraction-cache.ts
packages/static-analysis/src/index.ts
packages/static-analysis/src/mongoose.ts
packages/static-analysis/src/resolution.ts
packages/static-analysis/src/routes.ts
packages/static-analysis/src/types.ts
packages/static-analysis/test/analysis.test.ts
packages/storage/src/snapshot.ts
tools/benchmark-advanced.mjs
tools/verify-advanced.mjs
tools/verify-deployment.mjs
tools/verify-remediation.mjs
```
