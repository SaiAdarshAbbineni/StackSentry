# Diagnostic engine

Rules consume the validated graph, static result, and package inventory. Each returns findings with stable rule and finding identifiers, rule version, title, description, severity, certainty, affected graph entities, evidence IDs, investigation guidance, and limitations. Severity describes potential impact. Certainty describes what the evidence establishes.

Run rules sequentially from an explicit registry. Validate findings against known entities and evidence, merge duplicate identities, and sort by identifier. A rule exception produces a sanitized warning and allows other rules to run. A single runner bounds recorded findings at 2,000 and isolates work by checking cancellation between rules and within searches. Cycle analysis bounds graph vertices, and HTTP comparison stops at a fixed comparison budget. When a limit prevents completion, report partial diagnostics.

## Initial rules

- Module cycles use module SCCs. Report type-only participation and distinguish a cycle still present in the graph with type-only edges removed.
- Unresolved local imports require complete discovery inventory and a supported relative resolution miss. Suppress speculative aliases, ambiguous imports, and unavailable inventory.
- Workspace relationship mismatches require both packages to belong to an explicitly recognizable workspace and the source manifest to lack the dependency declaration. Support exact package paths and trailing single-directory wildcards. Unsupported workspace pattern sets leave the rule without a membership claim.
- Workspace package cycles use package-only SCCs of declared dependencies between recognized members. Their evidence is manifest declarations.
- Endpoint and method mismatch indicators require an absolute HTTP(S) loopback origin with a port, a unique observed application listen binding, and observed static routes on that application or a directly mounted same-file router. Method mismatch requires a matching literal path and a known client method. Endpoint mismatch stays advisory because the route inventory can omit dynamic registrations. Suppress comparisons for partial analysis, external origins, and uncertain routing.
- Configuration conflict is deferred. Duplicate numeric ports are insufficient to establish a conflict without deployment or execution context.
