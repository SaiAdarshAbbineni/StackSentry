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

Hosted Windows monitoring failed before its initial worker started in the baseline run. The hardening checkpoint fixes a local startup failure mode and splits clock-controlled tests from native event delivery. A fresh hosted run is still required to verify the correction on the affected runner.
