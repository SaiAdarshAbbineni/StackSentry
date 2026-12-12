# StackSentry interview guide

## 30-second introduction

StackSentry is a local-first tool for understanding how a software repository fits together. It reads JavaScript, TypeScript and supported deployment configuration, builds an architecture graph, and reports findings with links to the evidence. In my demo, an Express server listens on one port while Compose forwards traffic to another. I inspect the evidence, fix the copied fixture, and show the change in a new snapshot.

## Two-minute explanation

Cross-component bugs often hide between source code, package manifests and deployment files. StackSentry inventories these files without executing them, uses the TypeScript compiler API to extract supported static facts, and builds a directed graph with stable identities. A separate system projection presents application, package and Compose service boundaries while retaining the detailed graph. The CLI and dashboard use the same analysis pipeline.

The local dashboard sends a scan request to a loopback API. A bounded scheduler starts work in a Node worker thread. SQLite stores terminal job state, findings and versioned snapshots. Server-sent events report progress. The next scan can reuse source observations whose fingerprints match, while recomputing resolution, architecture and findings. This separates content reuse from conclusions that depend on the current repository.

The challenge is deciding when evidence is strong enough to speak. For example, a matching number does not establish what program a service starts. A port advisory requires a scoped Compose configuration, a reliable explicit binding, and a supported listener. I would extend the supported cases only after adding fixtures for ambiguity and measuring where the rule abstains. [Scan pipeline](../packages/core/src/scan.ts) · [Deployment model](../packages/core/src/deployment-model.ts)

## Technical questions

1. **Who benefits?** A developer investigating repository structure, dependencies or configuration inconsistencies before running a full system.
2. **Why local-first?** The core pipeline reads repositories and writes history locally. It works without an external model service.
3. **Why TypeScript?** It gives module contracts and exposes the compiler AST for the initially supported ecosystem.
4. **Why a monorepo?** The CLI and local platform can share a versioned scan contract while workspace packages retain explicit responsibilities.
5. **What are the major boundaries?** Discovery inventories. Core orchestrates. Static analysis extracts. Graph relates. Diagnostics checks. Jobs schedules. Storage persists. The API and dashboard present.
6. **What happens after pressing Start scan?** The API checks the session and root. The scheduler claims a queued job. A worker scans and projects a snapshot. The coordinator persists it and publishes terminal status. [Scheduler](../packages/jobs/src/index.ts)
7. **What does the AST give you?** Syntax nodes, lexical structure, and source locations for supported imports, bindings, routes and configuration references. [Extraction](../packages/static-analysis/src/extract.ts)
8. **Does the tool type-check or execute the target?** The scan uses bounded syntax analysis and module resolution. It does not run target code or configuration scripts.
9. **Why a directed graph?** An import or dependency points from the consumer to the thing it uses. The reverse traversal answers impact questions.
10. **What identifies a graph node?** Stable IDs constructed from scoped kinds and identifiers. Evidence IDs identify reusable source observations. [Graph construction](../packages/graph/src/index.ts)
11. **How do shortest paths work?** Breadth-first traversal finds an unweighted shortest path and reconstructs it from predecessors. [Graph algorithms](../packages/graph/src/graph.ts)
12. **How does impact analysis work?** It traverses incoming relationships within a visit budget and includes a distance and relationship for reachable dependents.
13. **How do you find cycles?** The dependency cycle routine computes strongly connected components over supported dependency edges. Cyclic components are surfaced as evidence-backed findings.
14. **Why add a system view?** It collapses module detail into a navigable hierarchy while preserving source-level graph IDs and evidence.
15. **How does incremental caching work?** A worker fingerprints current source and reuses compatible observations. Cache entries are scoped to the registration and canonical root. [Extraction cache](../packages/static-analysis/src/extraction-cache.ts)
16. **What does an incremental scan recompute?** It resolves imports against the current inventory and reruns graph construction, infrastructure interpretation and rules.
17. **Why worker threads?** Parsing and graph work run off the API event loop. Workers are bounded and may retain caches, but share the process security boundary. [Worker pool](../packages/jobs/src/worker-pool.ts)
18. **How is scheduling bounded?** The scheduler limits concurrent jobs, queue capacity, execution time and cancellation grace.
19. **Why SQLite?** Local history needs transactions, durable state and querying. SQLite avoids a standalone database service. [Storage](../packages/storage/src/index.ts)
20. **How is persistence atomic?** Snapshot encoding and terminal job updates are committed together. Invalid evidence references or a failed transition prevent persistence. [Snapshot validation](../packages/storage/src/snapshot.ts)
21. **Why SSE?** Progress is one-way server-to-browser data. A reconnect can read durable job state and resume the view. [API routes](../apps/server/src/index.ts)
22. **How does monitoring work?** Discovery supplies verified watch directories. The server coalesces changes and queues reconciliation when events are ambiguous or overflow. [Monitoring](../apps/server/src/monitoring.ts)
23. **How do you keep Windows paths consistent?** Root authorization and registration compare paths with native canonical resolution. Discovery still rejects junctions and symlinks in analyzed paths.
24. **How do you parse Docker configuration?** Dockerfiles use a narrow static parser. Compose uses bounded YAML parsing and rejects unsupported constructs such as aliases and overlays. [Infrastructure parser](../packages/core/src/infrastructure.ts)
25. **What is the difference between host and container ports?** The host port is the published entry point. The container target is where Compose forwards traffic and is compared with the bound app listener.
26. **What makes a useful finding?** A rule ID, affected entities, retained evidence, known scope, and guidance the engineer can investigate.
27. **How do you prevent false positives?** Require explicit bindings, retain certainty, and abstain from claims when critical evidence is incomplete or ambiguous.
28. **How is AI integrated?** An optional provider consumes bounded snapshot context with validated citations and restricted tools. External processing requires approval for the exact payload. [Investigations](../packages/investigation/src/investigate.ts)
29. **How do you secure the API?** Bind to loopback, validate Host and Origin and require a bearer token. Repository registration and snapshot queries remain constrained by the authorized roots. [API security](../apps/server/src/security.ts)
30. **Which security risks remain?** Concurrent filesystem replacement remains a best-effort boundary. SQLite history is local and unencrypted. Worker threads are not an operating-system sandbox.
31. **Where is performance variable?** On repeated 100-source Windows workloads, cold startup and source reads moved more than SQLite completion. A warm cache still needs to read current content.
32. **How do you test diagnostic accuracy?** Prelabel positive, negative, ambiguous and unsupported cases, verify the expected rule and evidence, and keep unsupported cases out of precision and recall denominators. [Labeled evaluation](../tools/deployment-evaluation.mjs)
33. **What does the current system intentionally leave open?** Effective Compose overlays, live network behavior, broad framework routing and automatic remediation are outside the supported implementation.
34. **What would you improve next?** Close the hosted Windows monitoring gate and expand coverage of evidence authorization and deployment contract rejection before adding new rule families.

Use the [demo guide](demo-guide.md) to rehearse. If asked about hosted CI, distinguish the successful Ubuntu job from the Windows failure and the local correction.
