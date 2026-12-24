# ADR 0015. Explicit deployment contracts

**Accepted by owner on 2026-12-24, within the documented scope.**

Select one standalone Compose file through an opt-in `deployment` object in the existing root policy. Keep declared host and container ports, scoped network names and aliases, and application associations in the versioned system projection. A service binding can name one already-inventoried source module. Competing entries remain ambiguous. A verified non-root build context with a unique observed listener can yield a potential association for exploration. Build metadata alone cannot verify which executable the container starts.

Require explicit bindings for cross-component diagnostics. A communication contract identifies a particular client module, method and path, a target service, and either a browser or container execution context. Request-bearing source and declaration coordinates remain inspectable. An additional `closedRoutes` assertion bounds the direct route set used for endpoint checks. Profiles, unclear listeners, unsupported networking, proxy rewriting, dynamic routing, and unresolved substitutions can prevent applicable rules from running. Findings are advisories about declared architecture and static source.

Persist the selected context as an optional field of system schema 1 and validate its stored references. Historical snapshots retain their existing system or detailed views. Keep the detailed graph, loopback security boundaries, and model disclosure controls. A parser-derived build context is used only to look up existing inventory. It grants no filesystem access.

Considered inferring executable identity from port equality, naming and Dockerfile commands. Port and name equality are weak evidence, and reliably interpreting Docker build layers would require unsupported semantics. Explicit contracts make the intended topology reviewable and limit false positives.
