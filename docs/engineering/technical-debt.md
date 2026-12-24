# Technical debt register

The live evaluation requires a separate review of factual support. The first ten-question run omitted the requested port value and returned generic validation in place of a correction. Measure variance across fresh conversations and models. Track buffered stream limits, cancellation on the provider side, explicit local-only runtime configuration and per-provider capability probing. Comparison context contains aggregate changes only. See the [production record](production-execution.md).

| Concern                        | Effect                                                                         | Status                                           |
| ------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------ |
| Filesystem replacement races   | Canonical checks narrow races without providing atomic containment             | Open                                             |
| CLI report disclosure          | Legacy full output can contain sensitive literal values and identifiers        | Open                                             |
| Worker process boundaries      | Worker threads share the service address space                                 | Open                                             |
| SQLite and profile permissions | Local history remains unencrypted and depends on host permissions              | Open                                             |
| Live model compatibility       | Local llama.cpp exercised. Ollama and hosted inference remain open             | Review model accuracy and authorize hosted costs |
| CI verification                | Native fixture correction passed at 2ff5fee. Hosted browsers remain unverified | Open                                             |
| Workspace scripts              | Explicit typecheck and lint lists grow with workspace count                    | Track without refactoring here                   |
| Architecture proposals         | Accept decisions only with owner approval                                      | Proposed ADRs are listed in the index            |

Selected deployments cover a narrow standalone Compose subset. Automatic executable identity, effective overlay configuration, runtime DNS, proxy rewriting and dynamically composed routes remain open. Public repository scans established useful coverage limits without enough reviewed findings for a real-world accuracy estimate.

Hosted Windows previously reported ROOT_LINK during native watcher inventory on an NTFS temporary volume. The later run at 0719716 passed the watcher and failed ten registration fixtures using a different resolver for their trusted parent. [Both jobs passed](windows-registration-checkpoint.md) with the fixture correction. [Windows job](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48984921520/job/150666063829)

| M9 concern                                | Remaining verification                                                                                                                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deployment policy and snapshot validation | Add focused negative cases for malformed binding and communication contracts, dangling stored references and cross-snapshot evidence, and coverage of partial API responses. |
| System view and API                       | Run focused authorization, paging, invalid-ID and loading/error tests. Compiled and Chrome verifiers cover workflows outside the Vitest coverage report.                     |
| Model disclosure                          | Add a contract-specific test ensuring deployment labels, policy fields and local source paths stay outside external payloads.                                                |
| Worker latency                            | Keep cold startup and source reads separate in performance checks. Batch variability is large and hosted storage overhead remains unmeasured.                                |

## Runtime import and reasoning

- The importer validates a narrow HTTP subset. An allowed ID or template can still encode private data. Require sanitization before submission. There is no remote attestation of operator labels or trace authenticity.
- Session mutations rewrite a bounded JSON document synchronously. Measure simultaneous reads, capacity pressure, WAL alternatives, purge behavior and active cancellation before increasing limits. Deletion is logical and cannot guarantee forensic erasure.
- Explicit service bindings and directed communication declarations establish service-level matches. Proxies, rewrites, endpoint identity and missing sampling data require review. Review whether an explicit port exception policy is needed.
- Extend independent semantic review beyond word checks and simple numeric assertions. Test model drift, other local providers and concurrent revocation during inference. See the [execution report](runtime-intelligence-execution.md).

## Runtime and remediation release blockers

- Repeat model evaluations across machines. Structured values and citation checks cannot validate every free-text conclusion.
- Profile concurrent large sessions. SQLite still serializes whole bounded imports. Consider indexed event rows only after measuring write contention. Cleanup is logical deletion and cannot guarantee physical erasure.
- Exercise forced termination at each disk and SQLite boundary, multi-process ownership, private Windows ACLs, alternate temp roots and adversarial rename races. Require a trusted local account and one server per store. Review recovery when the original root becomes unavailable.
- Keep remediation limited to explicitly reviewed root inputs. Detect more generated and sensitive content before widening scope. Compare complete graphs and operational probes under separate approval before claiming runtime resolution.

## M13 follow-up

- Validate resolver behavior against reviewed real projects. Custom conditions, unsupported exports, default router imports, path alias precedence and type/value namespace collisions need more ground truth.
- Profile repeated large and high-fan-out projects. The existing 2,000-source cap and metric budgets limit coverage. Review limits before raising them.
- Improve source chains for router prefixes and symbol forwarding. Expose exact policy source ranges, richer impact paths and use a common adapter contract for additional frameworks.
- Validate dynamic configuration, partial service mappings, model aliases and duplicate data models. Keep other ORM adapters and further correction strategies outside current claims.
- The live AI corpus is small. Add independent checks of claim entailment and topic relevance, including unsupported authorization and authentication claims.

## M14 follow-up

- Validate Git status under platform line-ending rules, unusual encodings, shallow and packed histories, linked worktrees, submodules and large object stores. Improve failure diagnostics while protecting paths.
- Add trusted policy pinning, distinct stable identities for multiple equivalent observations and stronger missing-evidence handling. File-level impact currently approximates package ownership and cannot prove symbol-specific breakage.
- Strengthen release redaction for unusual path secrets. Expand graph workloads and measure repeated end-to-end latency with cold and warm object caches.
- Verify multi-root selection, service restart, UI cancellation and local model interactions in supported VS Code versions. Add private host authentication beyond the bearer and port assumption. The extension uses CommonJS and separate host tests outside the TypeScript workspace.
- Confirm hosted CI on the published SHA and review SARIF compatibility before authorizing uploads. Assess the Mongoose declaration-only cycle and missed relative Express imports in the [M13 samples](checkpoint-m13.md).

## M15 follow-up

- Prioritize concurrent path replacement tests, private temporary storage and crash cleanup. Check worker cancellation during Git subprocesses and measure peak memory. A cooperative deadline cannot interrupt every synchronous operation.
- Gate packaging on a matching CLI worker build. Test missing worker files, PATH provenance, packed object stores, case-sensitive volumes and Windows long paths.
- Cover the new policy read and worker routes directly under coverage. Bound and test long paths, large finding lists, high-frequency progress, snapshot switching and keyboard focus restoration in every panel.
- Test screen readers, high contrast, mobile theme access, native confirmation dialogs, zoom, editor restricted mode, cancellation during active scans and service restart. Improve cross-view evidence matching and navigation between static and runtime views.

## Private candidate follow-up

The [candidate record](release-checkpoint.md) adds evidence for link replacement, recovery at APPLIED, migration interruption, expiry and local installation. Keep atomic containment, crash windows between file creation and ownership persistence, Windows directory ACLs, release provenance and sustained storage pressure open. Test a second approved provider before expanding model compatibility claims. Qualify clean VM upgrades with realistic data, native assistive technology, additional editor versions, signing and artifact custody before public distribution.
