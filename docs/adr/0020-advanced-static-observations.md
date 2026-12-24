# ADR 0020. Bounded advanced observations

**Accepted by owner during the M13 acceptance checkpoint, 2026-12-24.**

Repositories use local aliases, conditional exports, routers and data models whose ownership cannot be explained by package edges alone. Extend source observations, rebuild relationships on every scan and keep a versioned optional projection on the existing system snapshot. Use the current authorized reader and a fixed set of built-in adapters. Preserve older snapshots and refuse unsupported conclusions. Expose filtered pages locally and constrain model evidence to handles, categories and bounded metrics.

A full TypeScript compiler host would add language fidelity but needs a restricted virtual filesystem and a larger memory budget. Executable plugins could cover more frameworks but would run untrusted code. A separate symbol database would add schema and transaction coordination. The chosen projection trades completeness for repeatable bounded reads and simple history. It also duplicates some graph information. Alias conflicts, incomplete routing, ambiguous exports and exhausted traversal budgets must remain visible.

Governance v1 is declarative and opt-in. Suppression changes reporting, never the underlying observation. Existing ADR 0019 limits remediation to isolated Compose target edits. All additional strategies remain advisory. No approval is inferred for new writes, network access or project execution.
