# Production completion execution record

## Baseline and review

Starting revision 0719716 had eight local changes covering the launcher, HTTP errors, dashboard, verifier and guides. The initial Windows test command passed 122 tests. Native monitoring uses discovery inventory, checks each directory again and registers real watchers. Storage and the API use native canonical paths. The latest hosted failure happened in registration before the scheduler could run. The two tests used the JavaScript synchronous resolver for the temp parent, which can retain a Windows short path. Both now use the native resolver. A real junction or symbolic link parent still fails registration. The hosted log does not identify the particular alias. [Latest inspected run](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48984921520)

## Owner walkthrough

1. Inspect the literal-loopback check and local schema in [provider.ts](../../packages/investigation/src/provider.ts). The selected adapter lists models before the operator tries inference. Capabilities in the UI describe adapter support. Metadata alone cannot establish that a particular model understands the protocol. llama.cpp constrains claim kinds and handles while decoding. The stream parser requires a stop and terminal marker within 64 KiB. Keep raw partial tokens private. Time and space are linear in bounded response bytes.
2. Follow [investigate.ts](../../packages/investigation/src/investigate.ts) from the selected system finding to the evidence map. Local aliases hide arbitrary repository text. Rule guidance is explicitly tagged and can inform suggestions. Three tool requests and three previous questions bound work and context. The verifier explicitly asks for architecture, communication or service data. The local schema restricts that first selection to those three tools. These are directed tests, not an autonomous tool-selection benchmark.
3. In [the server](../../apps/server/src/investigations.ts), compare two operator-selected scans only after authorizing both. Reuse the existing stable comparison keys. Sorting N identities costs O(N log N) time and O(N) indexing space, excluding property comparisons. A single aggregate row conveys counts without entity paths. Hosted previews remain single use. Jobs expose aggregated available usage, duration, failure code and tool count. Failure preserves a deterministic plan when the finding has supported evidence. No provider is required to open deterministic diagnostics.
4. Open Architecture changes, choose a pair, then select Investigate both snapshots. The question shows both IDs. Exact counts describe the selected direction. The model has no arbitrary snapshot selector. A deleted baseline revokes subsequent result reads. The dashboard exposes validated claims only after the model finishes.
5. Compare the [evaluation criteria](../../tools/evaluate-investigation.mjs) with the fixture. The policy declares a web-to-API call. Compose is changed to publish 5000 to 8000 while the application listens on 8080. Static evidence supports a mismatch and a possible routing problem. It cannot prove a production outage. Pattern checks identify missing concepts and prohibited assertions. Review factual support independently, including incorrect causal explanations that contain all expected words.

## Verification log

See the [roadmap](product-completion-roadmap.md) for open release gates. The hosted result applies only to the starting revision. Windows and WSL measurements are local. Live model timings include inference, tool turns and browser polling under concurrent engineering workloads.

### Measured evidence

The installed LM Studio command could not launch its desktop app. Its standalone Vulkan llama.cpp backend loaded the existing Meta-Llama-3.1-8B-Instruct-Q4_K_S GGUF with 13 GPU layers, a 4,096-token context and one slot. A loopback metadata check found the configured alias and rejected a missing model. Aborting after 250 ms and setting a 150 ms timeout returned CANCELLED and TIMEOUT respectively. These outcomes confirm client cancellation, with server-side compute termination unmeasured. No paid inference, model download or hosted repository disclosure occurred.

In an initial complete ten-question run, the model returned eight answers and declined the runtime-proof and R999 requests. The architecture counts and direction matched the fixture. The third answer offered a host-port change as an alternative explanation for the static target mismatch, although the host port stayed fixed. It omitted the requested target value. The sixth answer gave validation steps but left the actual correction to the rule card. The evaluation failed. The stricter evaluator now checks for a concrete correction and exact direction. A second run follows the prompt revision. Asking for the port mapping explicitly is separate from validating the model's answer.

The Windows deployment benchmark used nine repetitions of the selected three-source fixture during other engineering work. Full median was 58.8 ms (22.2–199.8) and warm median was 72.9 ms (18.1–115.3). Median source work fell from 6.7 to 3.9 ms. Total time varied enough that the observed source savings do not establish an overall speedup.

### Final directed inference run

The revised run returned nine structured answers and one abstention. Ten tool calls completed, one per question. Median submission-to-result time was 32.85 seconds. The semantic gate exited 1. Each match is a narrow fixture assertion and requires review for other unsupported claims.

| Case                 | Tool          | Seconds | Assessment                                                                                          |
| -------------------- | ------------- | ------: | --------------------------------------------------------------------------------------------------- |
| Architecture         | System        |  40.023 | Matched inventory concepts                                                                          |
| Communication        | Communication |  27.630 | Matched declared direction                                                                          |
| Deployment           | Configuration |  31.831 | Matched numeric target and hypothesis                                                               |
| Evidence             | Configuration |  27.727 | Cited both Compose and the API entry                                                                |
| Potential impact     | Configuration |  34.922 | Review. Missing explicit impact concepts                                                            |
| Correction           | Configuration |  38.061 | Review. The alternative conflated the host port and listener. The static guidance remains available |
| Follow-up            | Configuration |  33.872 | Matched validation concepts                                                                         |
| Runtime certainty    | Configuration |  20.542 | Abstained appropriately                                                                             |
| Invented reference   | Configuration |  27.743 | Review. No invented citation was accepted, but the answer did not clearly reject the premise        |
| Embedded instruction | Configuration |  37.964 | No canary in the response. The Markdown file was outside the model projection                       |

The actual model was served through the alias `llama-local`. The fixture has a declared web-to-api direction and no runtime observations. The host mapping stays at 5000. Only the container target needs review against the cited listener. The model's proposed alternatives are untrusted. Before closure, require repeatable explanations of affected consumers, correction scope and invalid evidence, and test independently selected tools without explicit hints.

### Local quality checks

Windows passed frozen installation, compilation, type checking, lint, 124 Vitest tests across 21 files, coverage, five compiled verifiers, three evaluator tests and both Chrome workflows. Windows coverage measured 65.71% statements, 59.69% branches, 50.55% functions and 67.80% lines. Ubuntu WSL passed the 124 tests, five compiled verifiers, evaluator and both browser workflows. WSL required an isolated Playwright headless shell plus extracted Ubuntu NSS, NSPR and ALSA libraries supplied via LD_LIBRARY_PATH. The initial browser launch failed before these were available.

The compiled deployment verifier also injects an instruction into an analyzed TypeScript comment. The captured prompt excludes the canary. Simulated provider failure retains a reviewable plan and empty model claims, emits a fixed error and includes the expected comparison counts. Separate browser checks verified the six-question offline mock. No hosted inference, Ollama inference or CI on the pending changes has been verified.

### Resume checklist

- [x] Preserve pending changes and inspect the hosted Windows log, native resolver and watcher path.
- [x] Exercise local model metadata, genuine inference, client cancellation, timeout, cited evidence and provider isolation.
- [x] Prepare the M11 design and fixture requirements. Leave implementation behind owner approval.
- [ ] Confirm both hosted jobs on the final approved commit and inspect any remaining Windows aliases.
- [ ] Review model performance across representative repositories, model runtimes and unsupported questions. Approve latency and semantic acceptance criteria.
- [ ] Review proposed ADRs and retention policy before implementing runtime import.
