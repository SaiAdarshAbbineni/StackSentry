# Product completion roadmap

## Audit and restart checklist

The owner accepted the existing architectural decisions within their documented limits and approved the [v1 scope](v1-release-scope.md) on 24 December 2026. See the [release checkpoint](release-checkpoint.md) for current evidence. Historical records retain their original results.

| Milestone | Implementation and evidence                                                                                                   | Remaining qualification                                                                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| M0–M6     | Local analysis, persistence, workers, API and dashboard                                                                       | Continue regression checks                                                              |
| M7–M9     | Cited investigations, monitoring, incremental comparison, 66 deployment cases and hosted Windows and Ubuntu checks at f24c906 | Dynamic associations and unsupported inputs remain explicit                             |
| M10       | Structured local inference and bounded evidence. Repeated 13-case Llama evaluation                                            | Second provider runtime and model performance targets                                   |
| M11       | Consented sessions, bounded imports, expiry and synthetic workload checks                                                     | Sustained write and revocation stress                                                   |
| M12       | One isolated port correction, static verification and crash restart drill                                                     | Windows ACL review, interruption across all write stages                                |
| M13       | Bounded observations and [three public source samples](checkpoint-m13.md)                                                     | Independent real-world precision study                                                  |
| M14       | Git, editor, policies and reports with [private verification](product-experience-execution.md)                                | Additional editor versions, trust and compatibility cases                               |
| M15       | Browser review, navigation, error and expiration journeys                                                                     | Assistive technology, keyboard and extended editor review                               |
| M16       | Versioned counters, link checks, migration and replacement drills, repeated worker measurements                               | Atomic containment, sustained load and budget review                                    |
| M17       | Private offline packaging and clean extraction verification                                                                   | Public distribution, signing and broader compatibility are outside the private approval |

## Acceptance plan

### M9 — Architecture intelligence closure

Core, discovery, storage and jobs depend on canonical local roots and the existing system v1 contract. Keep deployment associations explicit. Require Windows and Ubuntu CI, real watcher startup, alias rejection, 66 deployment cases and repeatable cold and warm timings. Review ADRs 0012, 0014 and 0015 before closure.

### M10 — Production investigation

Investigation, API and dashboard consume authorized snapshots and local HTTP or individually approved hosted completions. Require typed claims, bounded tools, opt-in comparison counts, aggregate usage and failure codes. Validate hostile prompts, scope revocation, cancellation, stream truncation, ten independent semantic cases and per-question latency. Require reviewed model compatibility, privacy and latency targets and approval of ADRs 0010, 0013, 0016 and 0017.

### M11 — Runtime intelligence

Import bounded observation sessions into separate storage and correlate with M9 identities. Add versioned session, event and comparison resources. Require expiration, isolation, ambiguity and sampling fixtures, measured import throughput and memory. ADR 0018, retention and limits approved. Exercise concurrent revocation, scale and cleanup before release. [Specification](../specifications/runtime-intelligence.md)

### M12 — Controlled remediation

The server binds a single target-port proposal to immutable source fingerprints and an expiring approval. Confirm private directory permissions, recovery after forced termination and hostile filesystem behavior on every supported platform before broadening scope. Further write capabilities require owner approval.

### M13 — Advanced analysis

The [supported subset](../specifications/advanced-intelligence.md) includes local project settings, workspace exports, mounted Express routes, Mongoose declarations, governance and graph metrics. Expand independent negative and ambiguous cases and measure real-world precision before release. Keep repository configuration inert.

### M14 — Developer workflow integration

Exercise the [versioned reports and editor integration](developer-integration-walkthrough.md) on additional owner-approved workflows. Depend on redaction and compatibility fixtures. Require deterministic exit codes, offline use, malicious path tests, unchanged legacy clients and measured startup time. Approve interfaces and publication permissions.

### M15 — Product experience

Build dashboard navigation, accessible evidence review and recovery flows on paged APIs and explicit loading, partial and error states. Require keyboard and browser scenarios, large graph interaction timings and secret-free screenshots. Approve supported browsers and accessibility targets.

### M16 — Security, reliability and performance

Harden discovery, API, scheduler and storage with reviewed containment, retention and resource policies. Version failure reasons and operational counters. Require interrupted migration recovery, concurrent file replacement tests, watcher overflow reconciliation, queue saturation and memory and latency distributions on both platforms. Approve threat model and budgets.

### M17 — Packaging and release

Build reproducible platform archives from the pinned workspace and define a release manifest with supported versions, checksums and migration compatibility. Require clean install, offline startup, upgrade and rollback drills, artifact size and startup measurements, dependency review and secret scanning. MIT and private candidate scope are approved. Signing, support and publication require separate decisions.
