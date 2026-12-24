# Developer workflow verification · 2026-12-24

[Incoming checkpoint](checkpoint-m13.md) · [Architecture](../architecture/developer-integration.md) · [Walkthrough](developer-integration-walkthrough.md)

## Local results

Node 22.23.5 and pnpm 12.26.0 on Windows and Ubuntu WSL passed frozen install, build, typecheck, lint, Prettier, 186 tests in 26 files, test coverage and the dashboard browser suite. Both passed compiled intelligence, platform, local API, deployment, system, advanced and remediation browser verifiers, the runtime benchmark, offline AI demo, three evaluation tests and the new CLI, Git and extension client verifier. The E2E checks use local fixture inference. No new live inference or remote disclosure was tested.

| Coverage           | Statements | Branches | Functions |  Lines |
| ------------------ | ---------: | -------: | --------: | -----: |
| M13                |     65.53% |   60.79% |    52.02% | 67.67% |
| M14 both platforms |     64.01% |   59.40% |    51.28% | 66.10% |

Unit coverage declined. Compiled subprocess, browser and editor checks run outside Vitest coverage. Improve direct tests for the Git adapter and command routing.

The independent fixture expects a passing baseline, two introduced findings (governance-forbid-layer and deployment-api-contract-mismatch), service dependency drift, renamed paths, and the API → web → page impact path. The gate returned 1 as intended. Tests also exercised invalid revisions, traversal, cancellation, malformed and excessive Git records, working-tree categories, unsupported policy, repository replacement, link substitution, missing evidence, cycles, high fan-out, stale review refusal, invalid credentials, outside-root registration, disconnect and the offline cited answer. No original-source modification was authorized.

The first Linux workflow rehearsal failed when short-lived Git commands closed stdin before Node wrote an empty string. The adapter now closes the pipe without a write for non-batch reads. Both CLI builds and targeted lint were repeated after this change. The three report commands extracted from the YAML then produced Markdown, SARIF and JSON on a separate WSL fixture and returned the expected failure for one introduced API mismatch. The YAML parsed locally. The GitHub runner, checkout, network fetch, retention and any upload remain unverified. The analyzer reference intentionally requires a reviewed SHA.

Windows samples validated against the [review schema](../specifications/review-v1.schema.json) and [SARIF 2.1.0 schema](https://json.schemastore.org/sarif-2.1.0.json) using Python jsonschema. Neither validation package is a project dependency. VS Code 1.151.1 loaded the development extension in an isolated profile, registered six commands, published two diagnostics through its Problems API using captured fixture findings, rejected stale evidence and executed Disconnect. Installation of the packaged VSIX succeeded in another isolated profile. Client tests exercised the real loopback API separately. No interactive end-to-end assertion covers every VS Code prompt or model response.

## Measurements

Single four-change integration samples in milliseconds. These include local system load and do not define latency guarantees. The range time includes Git subprocess startup. The editor measurement is the HTTP review round trip after scanning. Formatting times exclude startup.

| Operation           | Windows |    WSL |
| ------------------- | ------: | -----: |
| Dirty status        |  126.21 |  23.53 |
| Git range only      |  276.49 |  35.12 |
| Range and two scans |  983.25 | 205.76 |
| Impact review       |    0.79 |   0.73 |
| Comparison          |    0.12 |   0.07 |
| Combined            |    0.31 |   0.18 |
| Markdown            |    1.90 |   0.80 |
| SARIF               |    1.79 |   0.33 |
| Editor review       |    7.27 |   7.01 |

Run `node tools/benchmark-review.mjs` for pre-indexed synthetic graphs with 20 seeds, a four-way fan-out, a cycle and 20 findings. Medians of 11 runs in milliseconds, Windows / WSL. At larger sizes the traversal bound prevents complete impact enumeration. Comparison timings exclude indexing and traversal.

| Modules | Impact        | Comparison    | Markdown      | SARIF         | Coverage |
| ------- | ------------- | ------------- | ------------- | ------------- | -------- |
| 100     | 2.596 / 2.942 | 0.086 / 0.093 | 0.311 / 0.224 | 0.140 / 0.074 | Complete |
| 1000    | 8.873 / 8.569 | 0.634 / 0.575 | 1.967 / 1.738 | 0.075 / 0.038 | Partial  |
| 2000    | 8.816 / 6.247 | 1.430 / 1.118 | 2.417 / 1.568 | 0.076 / 0.035 | Partial  |

## Review scope

Changes span apps/cli, the authenticated review route in apps/server, the standalone apps/vscode-extension, packages/core review projection and exports, tests and the verification, benchmark and packaging tools. Documentation includes the checkpoint, architecture, CLI and workflow specifications, report schema, inactive workflow, walkthrough, roadmap, status, threat model and ADRs 0020 and 0021. No new application dependencies or storage migrations. See [open risks](technical-debt.md).

M14 is a local implementation under [accepted ADR 0021](../adr/0021-developer-workflows.md). Require hosted verification and owner review before release. M15 should focus on accessible evidence navigation, explicit partial states, cancellation and recovery across the dashboard and editor.
