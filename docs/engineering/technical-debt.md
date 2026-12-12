# Technical debt register

| Concern                        | Effect                                                                  | Status                                |
| ------------------------------ | ----------------------------------------------------------------------- | ------------------------------------- |
| Filesystem replacement races   | Canonical checks narrow races without providing atomic containment      | Open                                  |
| CLI report disclosure          | Legacy full output can contain sensitive literal values and identifiers | Open                                  |
| Worker process boundaries      | Worker threads share the service address space                          | Open                                  |
| SQLite and profile permissions | Local history remains unencrypted and depends on host permissions       | Open                                  |
| Live model compatibility       | Only fixtures and simulated requests were verified                      | Requires authorization                |
| CI verification                | Hosted browser execution remains unverified                             | Open                                  |
| Workspace scripts              | Explicit typecheck and lint lists grow with workspace count             | Track without refactoring here        |
| Architecture proposals         | Accept decisions only with owner approval                               | Proposed ADRs are listed in the index |

Selected deployments cover a narrow standalone Compose subset. Automatic executable identity, effective overlay configuration, runtime DNS, proxy rewriting and dynamically composed routes remain open. Public repository scans established useful coverage limits without enough reviewed findings for a real-world accuracy estimate.

Hosted Windows still failed native watcher readiness in run 48979906364. The test observed degraded health. The local follow-up preserves working watch handles when child installation fails and reports the failing phase and a fixed error code. The runner filesystem and exact failure phase require confirmation on a new hosted revision. [Windows job](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48979906364/job/150650080791)

| M9 concern                                | Remaining verification                                                                                                                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deployment policy and snapshot validation | Add focused negative cases for malformed binding and communication contracts, dangling stored references and cross-snapshot evidence, and coverage of partial API responses. |
| System view and API                       | Run focused authorization, paging, invalid-ID and loading/error tests. Compiled and Chrome verifiers cover workflows outside the Vitest coverage report.                     |
| Model disclosure                          | Add a contract-specific test ensuring deployment labels, policy fields and local source paths stay outside external payloads.                                                |
| Worker latency                            | Keep cold startup and source reads separate in performance checks. Batch variability is large and hosted storage overhead remains unmeasured.                                |
