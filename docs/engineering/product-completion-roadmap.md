# Product completion roadmap

## Audit and restart checklist

Verification applies to the named environments. This pass started from clean revision 2ff5fee. [Execution record](runtime-intelligence-execution.md)

- [x] M0–M4 implemented and verified locally. Workspace, CLI, discovery, AST analysis, graph and deterministic diagnostics have compiled fixture coverage. Untrusted project execution remains outside scope.
- [x] M5–M6 implemented and verified locally. SQLite, workers, authenticated loopback REST, events and dashboard have integration coverage.
- [x] M7–M8 implemented but partially verified. Cited investigation, incremental reuse, comparison and native monitoring work locally. Hosted Windows passed at 2ff5fee.
- [ ] M9 passed both hosted jobs at 2ff5fee. Review remaining proposed ADRs before formal closure.
- [ ] M10 incomplete. Review model accuracy and compatibility on more than one runtime. Repeat the thirteen static questions and synthetic runtime check on each release candidate.
- [ ] M11 first workflow implemented under approved ADR 0018. Review [measurements and remaining work](runtime-intelligence-execution.md).
- [ ] M12 implements the [isolated Compose workflow](remediation-execution.md) under approved ADR 0019. Review recovery and host isolation before wider release.
- [ ] M13 adds [bounded static observations](advanced-intelligence-execution.md). ADR 0020 is accepted. Review [real-project coverage](checkpoint-m13.md), deployment ambiguity and scale before hosted acceptance.
- [ ] M14 has a [local workflow implementation](developer-integration-execution.md). ADR 0021 is accepted. Hosted verification and interface acceptance remain open.
- [ ] M15 has [local implementation and verification](product-experience-execution.md). Review ADR 0022 and the [proposed v1 scope](v1-release-scope.md) before closure.
- [ ] M16 incomplete. Resolve residual security and load risks. M17 missing distribution and license approval.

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

Build reproducible platform archives from the pinned workspace and define a release manifest with supported versions, checksums and migration compatibility. Require clean install, offline startup, upgrade and rollback drills, artifact size and startup measurements, dependency review and secret scanning. Owner selects license, signing and support policy and authorizes publication separately.
