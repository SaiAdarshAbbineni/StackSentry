# Technical debt register

The live evaluation requires a separate review of factual support. The first ten-question run omitted the requested port value and returned generic validation in place of a correction. Measure variance across fresh conversations and models. Track buffered stream limits, cancellation on the provider side, explicit local-only runtime configuration and per-provider capability probing. Comparison context contains aggregate changes only. See the [production record](production-execution.md).

| Concern                        | Effect                                                                                  | Status                                           |
| ------------------------------ | --------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Filesystem replacement races   | Canonical checks narrow races without providing atomic containment                      | Open                                             |
| CLI report disclosure          | Legacy full output can contain sensitive literal values and identifiers                 | Open                                             |
| Worker process boundaries      | Worker threads share the service address space                                          | Open                                             |
| SQLite and profile permissions | Local history remains unencrypted and depends on host permissions                       | Open                                             |
| Live model compatibility       | Local llama.cpp exercised. Ollama and hosted inference remain open                      | Review model accuracy and authorize hosted costs |
| CI verification                | Windows fixture alias regression awaits hosted rerun. Hosted browsers remain unverified | Open                                             |
| Workspace scripts              | Explicit typecheck and lint lists grow with workspace count                             | Track without refactoring here                   |
| Architecture proposals         | Accept decisions only with owner approval                                               | Proposed ADRs are listed in the index            |

Selected deployments cover a narrow standalone Compose subset. Automatic executable identity, effective overlay configuration, runtime DNS, proxy rewriting and dynamically composed routes remain open. Public repository scans established useful coverage limits without enough reviewed findings for a real-world accuracy estimate.

Hosted Windows previously reported ROOT_LINK during native watcher inventory on an NTFS temporary volume. The later run at 0719716 passed the watcher and failed ten registration fixtures using a different resolver for their trusted parent. Confirm the native fixture fix in a subsequent hosted run. [Windows job](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48984921520/job/150666063829)

| M9 concern                                | Remaining verification                                                                                                                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deployment policy and snapshot validation | Add focused negative cases for malformed binding and communication contracts, dangling stored references and cross-snapshot evidence, and coverage of partial API responses. |
| System view and API                       | Run focused authorization, paging, invalid-ID and loading/error tests. Compiled and Chrome verifiers cover workflows outside the Vitest coverage report.                     |
| Model disclosure                          | Add a contract-specific test ensuring deployment labels, policy fields and local source paths stay outside external payloads.                                                |
| Worker latency                            | Keep cold startup and source reads separate in performance checks. Batch variability is large and hosted storage overhead remains unmeasured.                                |
