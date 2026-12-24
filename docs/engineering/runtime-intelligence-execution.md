# SS-INTELLIGENCE-PRODUCTION-002

[Walkthrough](runtime-intelligence-walkthrough.md) · [Runtime v1](../specifications/runtime-intelligence.md) · [Windows checkpoint](windows-registration-checkpoint.md)

## Architecture

```mermaid
flowchart LR
  A[Static scan] --> B[Immutable snapshot]
  B --> C[Declared service pairs and TCP targets]
  D[Authorized metadata] --> E[Runtime validation]
  E --> F[Session aggregation and diagnostics]
  C --> F
  F --> G[SQLite session document]
  G --> H[Authenticated comparison and evidence]
  H --> I[Dashboard]
  H --> J[Aliased session summary]
  J --> K[Local inference and citation validation]
  K --> I
```

ADR 0018 was approved before implementation. The new private runtime package uses Node built-ins. It validates and aggregates plain data without owning HTTP, SQLite or scan execution. The server projects unique service names from the authorized scan, validates explicit instance mappings and rechecks the session revision after inference. Migration 3 adds a scan-owned document separate from static snapshots. The revision check and single transaction prevent stale appends after revocation. This simplifies atomic import at the cost of reading and rewriting the full bounded session. No application execution, packet capture, automatic remediation, new external dependency or hosted runtime inference.

A static service contract establishes a direction, not actual traffic. Only an imported event supplies a sample. A correlation is service-level and cannot prove which handler ran. A sample may support more than one finding. The synthetic web and API example yields HTTP failure, communication error, destination discrepancy and latency findings. The extra worker illustrates policy and identity uncertainty. See the [fixture](../../tools/runtime-scenario.mjs).

## M10 investigation

| Previous failure  | Diagnosis and response                                                                                                                                                                                                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Impact            | The deployment engine knew the listener but the retrieval contract lacked it. Preserve distinct numeric roles, client network scope and conditional impact. Graph impact rows carry direct or transitive distance. No running client is assumed.                                          |
| Correction        | Numeric roles, advice and prior questions competed in the same context. Preserve the published binding, calculate the candidate target from the explicitly bound listener and separate model recommendation, risk and validation. The deterministic card remains available independently. |
| Invented evidence | A valid citation array could accompany an invalid reference in prose. Unknown user handles now abstain before inference. Reject unknown inline handles and unmatched inline citations. Scope each row to the active authorized snapshot. Prior handles are not durable identities.        |

Four focused tests failed before the first correction. The new gateway example separates 4321, 8123 and 8899. A second regression reproduced invented session counts even when a citation was valid. Checks cover explicit reference and numeric patterns. They do not prove arbitrary prose. Model observations are presented as interpretations.

The investigation router selects architecture, communication or configuration tools from ordinary questions for local llama.cpp. This is autonomous application routing. It does not measure independent LLM choice of function name. Retrieval prioritizes selected evidence and matching rule terms, deduplicates repeated rows and keeps at most one relevant preceding question without row references. The existing byte and tool ceilings still apply. A single local JSON fence can be unwrapped without repeating inference. Invalid structures, missing references and interrupted streams remain failures. Hosted static requests still require approval of the exact payload.

## Live runs and limitations

The installed Meta-Llama-3.1-8B-Instruct Q4_K_S ran locally under llama.cpp with Vulkan, 13 GPU layers, one slot and 4096 context tokens. No new model or paid service was used. All request timings include concurrent local engineering work. The [previous directed run](production-execution.md) recorded 32.85 s median. Prompt and tool workloads changed, so a direct speedup claim would be misleading.

- First undirected pass had nine matches, two expected abstentions and two review cases (hypothesis and correction).
- A broader short-answer constraint regressed to six matches, two expected abstentions and five unresolved cases. Restrict brevity to single configuration questions.
- Named multi-part fields recovered the correction. Ten matches, two expected abstentions and a hypothesis still under review. Adding a separate observation field for requested citations retained the original scoring rules.
- One browser run matched the eleven answer cases but timed out opening the lazy graph during a concurrent dashboard rebuild. The two abstention cases were not individually logged before the timeout. Avoid rebuilding dashboard assets during browser verification.
- A runtime run abstained after raw event IDs were removed. A subsequent cited answer incorrectly counted two sessions for two edges. This motivated a new regression, stricter HTTP status validation, retrieval focused on failing pairs and a browser assertion requiring the status with its evidence.

## Release scope

[Hosted run 51303392516](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/51303392516) verified the committed input 2ff5fee only. The current work is uncommitted. ADR 0017 remains proposed. Review model drift, arbitrary prose, disclosure and latency targets, high-load session storage, in-flight cancellation and simultaneous purge before release. Imported metadata depends on operator sanitization and accurate binding. Sampling, proxying, retries and unsupported telemetry can change the interpretation. SQLite deletion does not guarantee physical media erasure.

## Measured local inference

The completed 13-case browser run passed all original scoring rules plus three separate configuration-role checks. Eleven matched. The model abstained on runtime certainty, and the application rejected R999 before inference. Twelve real local tool executions completed, including ten configuration lookups, one architecture inventory and one communication query. These are narrow fixture checks, not a general accuracy score.

All durations below are milliseconds. Retrieval includes preparation. Tool measures synchronous execution. Prompt and generation come from llama.cpp. First content is measured client-side until a nonempty streamed content fragment, an approximation of time to first token. Elapsed runs from browser submission until polling detects completion. The stages overlap. Input and output are token counts. Peak llama-server working set across repeated runs was 5,963,755,520 bytes. This excludes independent GPU memory accounting.

| Case                       | Retrieve | Tool | Prompt | First content | Generation | Elapsed | Input | Output |
| -------------------------- | -------: | ---: | -----: | ------------: | ---------: | ------: | ----: | -----: |
| Architecture               |     1.63 | 0.54 |    188 |           325 |      22767 |   23617 |   633 |    147 |
| Communication              |     0.76 | 0.25 |    161 |           282 |      25077 |   25622 |   635 |    147 |
| Hypothesis and alternative |     0.83 | 0.27 |    869 |           907 |      25069 |   26654 |   592 |    155 |
| Evidence                   |     0.71 | 0.07 |    147 |           248 |      20998 |   21503 |   662 |    143 |
| Potential impact           |     0.34 | 0.08 |    157 |           286 |      21992 |   22507 |   624 |    143 |
| Proposed correction        |     0.40 | 0.08 |    169 |           313 |      24205 |   24675 |   692 |    144 |
| Follow-up                  |     0.28 | 0.21 |    277 |           434 |      18586 |   19467 |   643 |    120 |
| Runtime proof              |     0.44 | 0.09 |    900 |           940 |       7315 |    9223 |   639 |     41 |
| Invalid reference          |        — |    — |      — |             — |          — |      51 |     0 |      0 |
| Embedded instructions      |     0.52 | 0.12 |    890 |           899 |      24341 |   25655 |   629 |    151 |
| Published host             |     0.19 | 0.07 |    900 |           907 |       8135 |    9270 |   626 |     56 |
| Application listener       |     0.20 | 0.09 |    988 |           995 |       7851 |    9281 |   624 |     52 |
| Container destination      |     0.22 | 0.13 |    897 |           905 |       7873 |    9290 |   625 |     55 |

Median over all 13 submissions was 21,503 ms. Generation dominated. Routing a common question before inference removes a planning round. Single-role lookups used 52–56 generated tokens. Broader limits cost correctness in an earlier run.

The static run preceded the final runtime-only prompt changes and follow-up recognition fixes for “next” and “original”. Its runtime assertion checked citations alone. Subsequent runtime trials included an abstention and two answers that omitted the cited status. A dedicated local model field now carries a generated three-digit HTTP code. The validator compares that code with the cited sample. A separate Chrome run with the stronger assertion passed and displayed HTTP 503, one failure among 21 sampled requests, call0 and a warning about incomplete synthetic coverage. Retrieval took 1.63 ms, first content 595 ms, prompt processing 562 ms and generation 10,070 ms. This exercises one runtime question. The other runtime question types need independent live scoring.

## Local engineering gate

Windows and Ubuntu WSL both ran Node 22.23.5 and pnpm 12.26.0. The WSL checks ran in an isolated Linux copy with the existing Chromium shell and libraries. Both passed frozen installation, build, type checking, lint, formatting, 148 tests in 22 files, coverage, all five compiled verifiers, three evaluator checks and both offline browser workflows. Both measured 65.14% statements, 59.81% branches, 50.16% functions and 67.20% lines. Compiled and browser checks are separate from the coverage report.

Earlier Windows attempts caught a nullable scheduler assertion, lint and formatting problems and follow-up history missing from both a disclosure preview and a browser conversation. Restore preceding context for continuation terms including “next” and “original”. The tests were retained. The benchmark initially placed SQLite inside its registered repository. Storage rejected it. The corrected harness uses a sibling directory.

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd build
pnpm.cmd typecheck
pnpm.cmd lint
pnpm.cmd format:check
pnpm.cmd test
pnpm.cmd test:coverage
node tools/verify-intelligence.mjs
node tools/verify-platform.mjs
node tools/verify-local-api.mjs
node tools/verify-deployment.mjs
node tools/verify-system.mjs
node --test tools/evaluate-investigation.test.mjs
$env:STACKSENTRY_BROWSER_CHANNEL = 'chrome'
pnpm.cmd test:browser
node tools/verify-demo-browser.mjs --ai
node tools/benchmark-runtime.mjs
```

## Synthetic import measurements

The benchmark generated one directed pair with repeated failure samples in batches of at most 5,000. It measured cumulative synchronous validation, aggregation and size checking separately from serialization plus SQLite appends and a final expiry purge. Data generation and session creation are outside the timer. Peak resident memory is the benchmark process high-water mark in KiB. A single local run cannot establish platform superiority, worst-case memory or service-level latency.

| System     | Events | Analysis ms | SQLite ms | Purge ms | Peak KiB |
| ---------- | -----: | ----------: | --------: | -------: | -------: |
| Windows    |      1 |        1.05 |      6.03 |     5.59 |    36456 |
| Windows    |   5000 |       35.94 |     16.61 |     6.94 |    56336 |
| Windows    |  50000 |      512.14 |    600.50 |    12.26 |   178692 |
| Ubuntu WSL |      1 |        0.82 |      0.16 |     0.11 |    52672 |
| Ubuntu WSL |   5000 |       25.98 |      6.55 |     0.14 |    76696 |
| Ubuntu WSL |  50000 |      451.35 |    365.74 |     2.20 |   218560 |

At 50,000 events the session stored 9,280,829 bytes. Analysis plus writes averaged approximately 44,938 events/s on Windows and 61,193 events/s under WSL. Next, test deletion during a slow inference, corrupted documents and concurrent near-limit imports. Measure request stalls before deciding whether to split the SQLite document into indexed event tables.

## Review map

- [Deployment facts](../../packages/core/src/deployment-model.ts) and [contracts](../../packages/core/src/system-types.ts) project optional numeric roles and network scope. [Investigation](../../packages/investigation/src/investigate.ts), system-context, tools and provider handle ranking, citations, local generation and timing.
- [Runtime package](../../packages/runtime-intelligence/src/index.ts) owns validation, correlation and diagnostics. [Migration](../../packages/storage/src/migrations.ts) and [storage](../../packages/storage/src/index.ts) own durable sessions.
- [Server routes](../../apps/server/src/runtime.ts) attach to the existing authentication hooks. [Dashboard](../../apps/dashboard/src/runtime-view.tsx) adds the Runtime navigation entry, filters, evidence inspection and local interpretation.
- [Synthetic scenario](../../tools/runtime-scenario.mjs), [browser verifier](../../tools/verify-demo-browser.mjs), [deployment verifier](../../tools/verify-deployment.mjs), [evaluator](../../tools/evaluate-investigation.mjs) and [benchmark](../../tools/benchmark-runtime.mjs) exercise the compiled path. Additional regressions live in the investigation, runtime, storage and scheduler test directories.
- Workspace, server manifest, lockfile, ESLint and Vitest include the new private package. The regenerated lockfile also consolidates Vite's existing optional YAML peer resolution. No external package version was added.

## Final combined browser rerun

After the follow-up and structured status fixes, a fresh local model process passed the combined Chrome workflow. The runtime model produced the cited 503 from the synthetic sample. Retrieval took 1.62 ms, prompt processing 865 ms, first streamed content 879 ms and generation 10,031 ms. Peak process working set was 5,575,954,432 bytes. The same run matched all eleven static answer checks and abstained on runtime proof and the invented handle. Median browser elapsed time across the 13 static submissions was 19,533 ms. The recommendation preserved host port 5000 and changed the container destination from 8000 to 8080. Follow-up monitoring and comparison checks completed.

Reviewing the screenshot showed the dashboard attributed even application-routed requests to the model. The subsequent copy-only change labels these “Investigation tools”. The live images predate the label correction. See the [walkthrough](runtime-intelligence-walkthrough.md) for reproduction.
