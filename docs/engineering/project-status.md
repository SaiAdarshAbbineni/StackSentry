# Project status

StackSentry is under development. Metadata-only discovery, repository profiles, bounded source analysis, an architecture graph, and evidence-backed diagnostics are implemented. The local platform adds SQLite history, bounded scan workers, a loopback API, and a browser dashboard. See the [intelligence checklist](intelligence-execution.md) and [platform checkpoint](platform-execution.md) for verification and remaining limits.

| Task       | Status                                                                  |
| ---------- | ----------------------------------------------------------------------- |
| SS-001     | Completed                                                               |
| SS-002     | Completed                                                               |
| SS-003     | In progress                                                             |
| SS-004     | In progress                                                             |
| SS-005     | Completed                                                               |
| SS-006     | Completed                                                               |
| SS-007     | Completed                                                               |
| SS-008     | Completed                                                               |
| SS-009     | Completed                                                               |
| SS-010     | Completed                                                               |
| SS-011     | Completed                                                               |
| SS-012     | Completed                                                               |
| SS-013     | Completed                                                               |
| SS-014     | Completed                                                               |
| SS-015     | Completed                                                               |
| SS-016     | Completed                                                               |
| SS-017–019 | Verified on Windows                                                     |
| SS-020–028 | Verified on Windows                                                     |
| SS-030–036 | Verified on Windows                                                     |
| SS-040–047 | Verified on Windows, configuration conflict deferred                    |
| SS-050–054 | Verified on Windows                                                     |
| SS-060–065 | SQLite migrations, snapshots, and history verified on Windows           |
| SS-070–075 | Bounded workers, cancellation, and restart recovery verified on Windows |
| SS-080–087 | Loopback REST API and authenticated progress verified on Windows        |
| SS-090–107 | Dashboard workflows verified in Chrome on Windows                       |
| SS-108–109 | Local startup and verification commands exercised on Windows            |

SS-001 through SS-004 retain the project owner's supplied statuses. SS-005 establishes development tooling. Its [architecture proposal](../adr/0001-typescript-workspace.md) is accepted. See the [product scope](../specifications/product-scope.md) for planned behavior.

The [CI workflow](../../.github/workflows/ci.yml) ran on the intended M9 commit `bd9d3bf`. Hosted Ubuntu passed. Hosted Windows failed one native monitoring test during readiness. [Run 48979906364](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48979906364)

## Production audit

Run [48984921520](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48984921520) at 0719716 passed Ubuntu. Windows stopped on ten storage and scheduler fixture registration failures. The earlier monitor inventory failure was absent. [Run 51303392516](windows-registration-checkpoint.md) passed both jobs at 2ff5fee. See the [new execution record](runtime-intelligence-execution.md) for M10 and the first M11 implementation. [Execution record](production-execution.md) · [Remaining milestones](product-completion-roadmap.md)

## Repository discovery

SS-010 through SS-012 cover the first metadata-only discovery implementation and CLI integration. The CLI reports discovery status, counts, and elapsed time. The engine uses built-in exclusions, bounded traversal, and cooperative cancellation. The project owner accepted the five decisions listed in [ADR 0003](../adr/0003-repository-discovery-boundary.md).

The following discovery work remains open.

- Investigate stronger filesystem containment and add tests for concurrent entry replacement.
- Extend repository-local Git ignore support if Git index or external exclude sources are needed.

The discovery suite passed on hosted Ubuntu and Windows in run 48979906364. This includes directory symlink and junction exclusion.

SS-013 through SS-016 add repository-local ignore rules, bounded text reads, filename-based classification, package inventory, declaration evidence, and human and JSON CLI output. [ADR 0004](../adr/0004-repository-intelligence.md) is accepted.

## Local platform

M5 and M6 have a runnable implementation. The standard test suite and backend verifiers passed on Windows and Ubuntu WSL. The dashboard browser workflow passed in Chrome on Windows. Hosted Ubuntu passed the backend verifiers. Windows and Ubuntu passed the compiled verifiers at 2ff5fee. The [platform ADRs](../adr/README.md) for SQLite, scan workers, and loopback delivery are accepted. The [threat model](../security/local-platform-threat-model.md) records residual risks.

## Architecture investigations and incremental analysis

The optional investigation path supports bounded local model tools, follow-up questions, and validated citations from one stored scan. The worker scheduler supports full and incremental modes with isolated caches. Opt-in monitoring feeds the existing queue, and the dashboard compares compatible stored snapshots. See the [M7/M8 execution checklist](ai-incremental-execution.md) for verification and residual limitations.

## Advanced architecture intelligence

M9 adds a navigable system view, static Dockerfile and Compose observations, exact package policy checks, module environment-variable contracts, and an opt-in standalone deployment model with scoped port, origin, hostname and direct-route advisories. Both hosted runners passed at 2ff5fee. The follow-up run narrowed the native readiness error to root inventory on an NTFS temporary drive. The release preparation aligns native root resolution and preserves link rejection. Effective Compose overlays, runtime networking, automatic strong entry-point binding and broader policy types remain open. [Release checkpoint](resume-release-checkpoint.md)

## M10 through M12

The [M10 and M11 checkpoint](m11-release-checkpoint.md) predates remediation. M10 supports local cited investigation with model variability. M11 adds bounded imports, revision checks, deletion, expiry and projected reads. M12 supports one reviewed Compose destination change in a temporary subset under ADR 0019. [Execution record](remediation-execution.md) and [walkthrough](remediation-walkthrough.md). All three await release review. Hosted success at 2ff5fee excludes these changes.

## M13 advanced intelligence

A bounded implementation is available locally for supported resolver, symbol, HTTP, Mongoose, configuration, governance and metric observations. See the [execution record](advanced-intelligence-execution.md). ADR 0020 is accepted. The [M13 checkpoint](checkpoint-m13.md) records three real source samples and an isolated benchmark. The cumulative implementation passed hosted checks at f24c906. Remediation scope remains unchanged.

## M14 developer workflows

Local CLI review, read-only Git analysis, strict policy checks, structured exports, a reusable workflow example and a private VS Code adapter are implemented. [Verification and limitations](developer-integration-execution.md). ADR 0021 is accepted. See the [acceptance gates](checkpoint-m14.md). The project CI ran at f24c906. Publication and external report uploads remain separate.

## M15 product experience

[Local implementation and measurements](product-experience-execution.md) cover the dashboard shell, opt-in demo, findings and evidence, policy verification, Git comparison, report download, private editor and investigation workflows. The owner accepted ADR 0022 and [v1 scope](v1-release-scope.md). Accessibility, containment and hosted verification remain release gates. Hosted run [51606351856](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/51606351856) passed both jobs at f24c906.

## M16 and M17 private candidate

[Release evidence](release-checkpoint.md) records scheduler counters, hard-link rejection, concurrent replacement and interruption drills, worker measurements, the dashboard expiration check and offline packages. The owner approved the [private candidate scope](../adr/0023-private-release-candidates.md) and chose MIT. The [roadmap](product-completion-roadmap.md) distinguishes local implementation from remaining qualification and public release.
