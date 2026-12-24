# ADR 0011. Incremental source observations

**Accepted by owner on 2026-12-24, within the documented scope.**

Use a bounded process-memory cache for reusable unresolved source observations. Key results on verified repository identity, path, parser and extraction semantics, and decoded-content SHA-256. Keep the default scan full. Each incremental scan rebuilds module resolution, graph, and findings using fresh discovery and configuration.

Metadata-only reuse would miss content changes with preserved file timestamps. Graph-level caching needs invalidation across files, manifests, aliases, and ignore rules. A SQLite extraction cache could preserve cold-start value, but the extracted route and configuration metadata require a separate storage and privacy decision.
