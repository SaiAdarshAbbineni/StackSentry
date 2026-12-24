# Architecture overview

The local serving stack adds a loopback API, SQLite-backed scan history, worker execution, and a same-origin dashboard around the existing CLI engine. See the [platform architecture](platform-architecture.md).

The optional investigation package sits behind the local API and consumes stored snapshots. Core remains independent of model services. Workers keep bounded, repository-scoped source observations and still resolve relationships and evaluate diagnostics on each scan. Monitoring feeds the existing scheduler, and comparison uses stored snapshots. [Investigation specification](../specifications/ai-intelligence.md) · [Incremental analysis specification](../specifications/incremental-analysis.md)

StackSentry will analyze repositories locally. The architecture is constrained to a modular monolith in a pnpm monorepo, with explicit module boundaries and no required cloud services or separately deployed analysis components. TypeScript is the proposed primary language. JavaScript and TypeScript repositories are the initial analysis targets.

## Proposed analysis flow

1. Repository Discovery inventories files and identifies relevant repository boundaries.
2. Static Analysis parses supported source and extracts relationships with source locations where available.
3. Architecture Graph builds a model of components and their relationships.
4. Diagnostics evaluates deterministic rules against that model and associates each finding with supporting evidence.
5. The CLI presents findings. A Persistence Layer can store graph and diagnostic results locally once storage requirements are defined.

Proposed module contracts would carry typed records across these boundaries. A finding could carry the rule identifier, affected components, and source references. A source reference could include the repository-relative path and a line or range. The graph and finding schemas, parser, storage technology, and placement of analysis modules remain open.

The CLI owns argument parsing, command routing, and process output. Core profiles the repository once, then supplies a bounded reader and inventory to JavaScript and TypeScript analysis. The graph builds directed relationships from static and manifest evidence, and diagnostics evaluates supported rules. Discovery owns filesystem traversal and keeps its filesystem operations metadata-only. See the [analysis pipeline](analysis-pipeline.md) for the data flow and package dependencies.

## Longer-term components

The dashboard presents stored graphs and findings, and can request an optional model interpretation. Runtime intelligence imports authorized observations. Controlled remediation verifies a single approved Compose port change in a disposable workspace. The [product experience](product-experience.md) connects these workflows with bounded Git comparisons and private editor review.

## Trust boundary

Analyze repository files and configuration as untrusted data. Read and parse inputs without running repository code, scripts, plugins, or configuration that loads as executable code. Any execution of analyzed repository code requires authorization.

See the [product scope](../specifications/product-scope.md) and [ADR process](../adr/README.md).

The [system intelligence layer](system-intelligence.md) adds hierarchy, infrastructure observations, and scoped findings over the detailed graph. New scans carry the system projection. Older snapshots retain the detailed graph and diagnostics.

The [remediation coordinator](remediation-engine.md) runs inside the authenticated server. Core supplies source identities and static rescans. Investigation supplies advisory context only. Approval covers one temporary copy under ADR 0019.

[Advanced intelligence](advanced-intelligence.md) adds optional system observations, symbol and database relationships, paged exploration and static governance. Accepted ADR 0020 preserves runtime separation and isolated remediation scope. [Developer workflows](developer-integration.md) build deterministic comparison and impact reports over the existing observations.
