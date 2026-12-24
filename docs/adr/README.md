# Architecture decision records

Use this directory to record architectural decisions and the reasoning behind them.

- [ADR 0001. TypeScript workspace and module boundaries](0001-typescript-workspace.md) is accepted.
- [ADR 0002. CLI command routing](0002-cli-command-routing.md) is accepted.
- [ADR 0003. Repository discovery boundary](0003-repository-discovery-boundary.md) is accepted for its listed decisions. Hardening and Linux verification remain open.
- [ADR 0004. Repository intelligence and scoped text reads](0004-repository-intelligence.md) is accepted.
- [ADR 0005. Isolated TypeScript source analysis](0005-static-analysis-boundary.md) is accepted.
- [ADR 0006. Graph and diagnostic evidence contracts](0006-graph-and-diagnostic-evidence.md) is accepted.
- [ADR 0007. Local SQLite storage](0007-local-sqlite-storage.md) is accepted.
- [ADR 0008. Bounded local scan workers](0008-bounded-local-scan-workers.md) is accepted.
- [ADR 0009. Same-origin local platform](0009-loopback-dashboard.md) is accepted.
- [ADR 0010. Snapshot-scoped architecture investigations](0010-snapshot-scoped-investigations.md) is accepted.
- [ADR 0011. Incremental source observations](0011-incremental-source-observations.md) is accepted.
- [ADR 0012. Retained workers and reconciled monitoring](0012-retained-workers-and-monitoring.md) is accepted.
- [ADR 0013. Local investigation tools and continuity](0013-local-investigation-tools-and-continuity.md) is accepted.
- [ADR 0014. Additive system architecture layer](0014-system-architecture-layer.md) is accepted.
- [ADR 0015. Explicit deployment contracts](0015-explicit-deployment-contracts.md) is accepted.
- [ADR 0016. System-scoped investigation and fix planning](0016-system-investigation-planning.md) is accepted.

- [ADR 0017. Local structured inference and authorized comparison](0017-local-structured-inference.md) is accepted.
- [ADR 0018. Runtime observation sessions](0018-runtime-observation-sessions.md) is accepted.
- [ADR 0019. Exact single-file remediation](0019-isolated-remediation.md) is accepted for isolated writes and static verification only.
- [ADR 0020. Bounded advanced observations](0020-advanced-static-observations.md) is accepted.
- [ADR 0021. Local developer workflows](0021-developer-workflows.md) is accepted.
- [ADR 0022. Dashboard review and evidence handoff](0022-dashboard-review.md) is accepted.

- [ADR 0023. Private release candidates](0023-private-release-candidates.md) is accepted for its listed scope.

## Proposed convention

Give each ADR a sequential filename such as `0001-example-decision.md`. Include the status, context, options considered, decision or proposal, and consequences. Record an approval reference when a decision is accepted.

Start each unapproved decision as **Proposed** and review it with the project owner. Use **Accepted** after approval and **Superseded** when a later accepted ADR replaces it. Link superseded and replacement records to preserve the history.

Update the [architecture overview](../architecture/overview.md) when an accepted decision changes the documented design.
