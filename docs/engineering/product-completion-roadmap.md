# Product completion roadmap

## Audit and restart checklist

Verification applies to the named environments. The working tree started at 0719716 with eight pending AI changes. Recheck Git status before resuming. [Execution record](production-execution.md)

- [x] M0–M4 implemented and verified locally. Workspace, CLI, discovery, AST analysis, graph and deterministic diagnostics have compiled fixture coverage. Untrusted project execution remains outside scope.
- [x] M5–M6 implemented and verified locally. SQLite, workers, authenticated loopback REST, events and dashboard have integration coverage.
- [x] M7–M8 implemented but partially verified. Cited investigation, incremental reuse, comparison and native monitoring work locally. Hosted Windows verification is open.
- [ ] M9 implemented but not externally verified on the corrected revision. Inspect both jobs after owner-approved publication.
- [ ] M10 incomplete. Review model accuracy and compatibility on more than one runtime. Repeat the ten live cases on each release candidate.
- [ ] M11 design only. Obtain session and retention approval before implementation.
- [ ] M12 deferred pending authorization design. M13–M15 incomplete extensions of existing static analysis, CLI and dashboard.
- [ ] M16 incomplete. Resolve residual security and load risks. M17 missing distribution and license approval.

## Acceptance plan

### M9 — Architecture intelligence closure

Core, discovery, storage and jobs depend on canonical local roots and the existing system v1 contract. Keep deployment associations explicit. Require Windows and Ubuntu CI, real watcher startup, alias rejection, 66 deployment cases and repeatable cold and warm timings. Review ADRs 0012, 0014 and 0015 before closure.

### M10 — Production investigation

Investigation, API and dashboard consume authorized snapshots and local HTTP or individually approved hosted completions. Require typed claims, bounded tools, opt-in comparison counts, aggregate usage and failure codes. Validate hostile prompts, scope revocation, cancellation, stream truncation, ten independent semantic cases and per-question latency. Require reviewed model compatibility, privacy and latency targets and approval of ADRs 0010, 0013, 0016 and 0017.

### M11 — Runtime intelligence

Import bounded observation sessions into separate storage and correlate with M9 identities. Add versioned session, event and comparison resources. Require expiration, isolation, ambiguity and sampling fixtures, measured import throughput and memory. Approve ADR 0018, retention and limits before migration. [Specification](../specifications/runtime-intelligence.md)

### M12 — Controlled remediation

Core, API and dashboard need immutable scan digests and an authorized bounded reader. Define single-file proposals with before hash, edit type, evidence and expiry. Require dry-run applicability, stale rejection, traversal and race tests, review of rollback and a diff-size benchmark. Owner separately approves preview and any future write capability.

### M13 — Advanced analysis

Extend static analysis and graph with versioned resolver observations and confidence for aliases, re-exports and dynamic routes. Depend on a labeled corpus and bounded parsing. Require measured precision, recall, unsupported cases and graph build cost. Never execute project configuration. Approve language coverage and accuracy gates.

### M14 — Developer workflow integration

Version CLI machine output and proposed editor or CI annotations against stable rule IDs. Depend on redaction and compatibility fixtures. Require deterministic exit codes, offline use, malicious path tests, unchanged legacy clients and measured startup time. Approve interfaces and publication permissions.

### M15 — Product experience

Build dashboard navigation, accessible evidence review and recovery flows on paged APIs and explicit loading, partial and error states. Require keyboard and browser scenarios, large graph interaction timings and secret-free screenshots. Approve supported browsers and accessibility targets.

### M16 — Security, reliability and performance

Harden discovery, API, scheduler and storage with reviewed containment, retention and resource policies. Version failure reasons and operational counters. Require interrupted migration recovery, concurrent file replacement tests, watcher overflow reconciliation, queue saturation and memory and latency distributions on both platforms. Approve threat model and budgets.

### M17 — Packaging and release

Build reproducible platform archives from the pinned workspace and define a release manifest with supported versions, checksums and migration compatibility. Require clean install, offline startup, upgrade and rollback drills, artifact size and startup measurements, dependency review and secret scanning. Owner selects license, signing and support policy and authorizes publication separately.
