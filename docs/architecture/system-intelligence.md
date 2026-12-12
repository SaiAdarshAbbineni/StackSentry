# System intelligence

```mermaid
flowchart LR
  Files[Discovered repository inventory] --> Reader[Bounded repository reader]
  Reader --> AST[Static JavaScript and TypeScript analysis]
  AST --> Detail[Detailed graph]
  Reader --> Infra[Dockerfile and Compose observations]
  Reader --> Policy[Explicit JSON policies]
  Detail --> System[System projection and findings]
  Infra --> System
  Policy --> System
  System --> Stored[Optional system snapshot field]
  Stored --> API[Authorized system and comparison API]
  API --> UI[Dashboard]
  Stored --> AI[Bounded investigation context]
```

Core owns file reading, infrastructure parsing, and aggregation. Static analysis owns AST interpretation and the existing graph package owns detailed edges and traversal. The server queries stored data and delegates bounded path and impact requests to the existing cached graph. Worker projection carries the optional system layer to SQLite through the existing snapshot transaction.

System and deployment containers own navigable children. Their descendants include declared services, Dockerfile stages, observed application groupings, packages, modules, declarations, endpoints, configuration mentions and external dependencies. The model projects containment and bounded dependency aggregation. Dockerfile inheritance, stage copies, and in-inventory Compose builds yield declared build relationships. Exact loopback method and route matches on one observed listener yield potential communication. Network topology and runtime behavior remain unknown.

## Environment contracts

This root `stacksentry.config.json` declares a closed set of variable names for a single analyzed source module.

```json
{
  "enabled": true,
  "environmentContracts": [
    { "module": "apps/api/main.ts", "variables": ["PORT"] }
  ]
}
```

`configuration-contract-missing-variable` v1 produces a supported warning when a retained static expression such as `process.env.LOG_LEVEL` refers to a name outside that list. It links the static reference and policy file, with one finding per missing name per module. Verify whether the contract needs updating. Dynamic names, modules outside the contract, and incomplete source graphs are outside the rule's scope. Operators should use a closed list only where they own the runtime configuration contract. The scanner reads no environment values or referenced environment files.

The system layer has its own evidence catalogue with positions in infrastructure files. It can also cite detailed graph evidence. Findings carry the rule version, certainty, affected entities and investigation guidance. Policy evaluation uses exact, uniquely named package pairs and a present dependency with evidence. Compose checks require a supported complete standalone document. Limits and unsupported scope produce warnings instead of absence claims.

Every full or incremental scan rereads Compose, Dockerfile and policy observations. The static observation revision changed for listen hosts and Vite proxy extraction. Resolution, projection and rule evaluation rerun even for unchanged source. Historical detailed snapshots remain readable, and their system section is unavailable until a new scan creates it. System changes are compared only between two complete compatible projections.

## Selected deployment and contracts

The optional policy `deployment` names one inventory-visible Compose file. `bindings` associate a service and an exact source module. Competing paths produce an ambiguous association. A single observed listener inside a non-root build context with a discovered Dockerfile can yield a potential association for exploration. A missing entry yields an unresolved association. Build scopes, Docker COPY, WORKDIR and package files do not establish what process launches. Strong automatic entry-point identification remains open.

The [deployment model](../../packages/core/src/deployment-model.ts) keeps bridge, host and unknown network contexts distinct. A service without an explicit network uses the implicit Compose default bridge. Literal aliases are scoped to their declared network. The dashboard shows the selected context and module association. The authenticated finding context carries the policy, Compose declarations, client or listener evidence and available bounded detailed-graph impact.

An optional communication contract binds an observed client method and exact path to one intended service. A browser contract compares a direct local HTTP origin with the published TCP host port. A container contract checks the shared network, service or alias and target listener port. A container's loopback points back to the client container. The model does not resolve DNS or infer a client's execution context from the source path.

The route rule requires `closedRoutes: true` on the target binding and supported direct routes in that module. Route mounts, dynamic or wildcard paths, middleware, proxy rewrites and implicit HEAD or OPTIONS behavior can prevent a finding. A deployment relationship records declared intent. Its findings remain static advisories. [ADR 0015](../adr/0015-explicit-deployment-contracts.md)
