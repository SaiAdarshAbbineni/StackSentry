# Architecture investigation walkthrough

```mermaid
sequenceDiagram
  participant UI as Investigate view
  participant API as Loopback API
  participant SQLite
  participant Provider
  UI->>API: Submit question and scan ID
  API->>SQLite: Load immutable scoped snapshot
  API->>API: Rank entities and project opaque rows
  API-->>UI: Accept with investigation ID
  API->>Provider: Fixed instruction and bounded context
  Provider-->>API: JSON claims with row handles
  API->>API: Validate shape and resolve cited rows
  UI->>API: Request investigation status
  API-->>UI: Labelled claims and local references
```

For an external adapter the UI first requests a preview. The server returns the exact messages, destination, and a five-minute, single-use approval token. A subsequent request must match the previewed scan, model, destination, and payload before it can start. [HTTP routes](../../apps/server/src/investigations.ts)

## Inspect the code

1. [Provider adapters](../../packages/investigation/src/provider.ts) translate the same instruction and context into the two supported HTTP protocols. The service reads a capped response and aborts on a deadline. Mock providers exercise this boundary without network traffic.
2. [Scoped tools](../../packages/investigation/src/tools.ts) validate scan ownership and identifiers. Graph traversal delegates to the established adjacency implementation. Local models can request an allowlisted tool using an opaque node or citation handle. Each tool result is projected before it reaches the model. Hosted models receive a single approved payload.
3. [Context and validation](../../packages/investigation/src/investigate.ts) rank text matches and gather nearby relationships. For example a question containing `src/orders.ts` can select that local path. A provider sees short handles such as `N1`, relationship types, and citation rows such as `R2`, while the local mapping carries real graph IDs. The exact user question is still part of the messages.
4. [Dashboard](../../apps/dashboard/src/investigate-view.tsx) decodes the API response, polls while a job is running, and renders text and links to graph entities or findings. The API keeps results in memory and links them to a single historical scan.

With a fixed small result limit, lexical ranking performs one linear pass over the nodes and findings and retains a bounded shortlist. Dependency and impact queries reuse BFS over the visited part of the graph. A byte budget and row limit apply to the serialized context independently of traversal limits. If the ranker finds no relevant evidence for a focused question, the service returns insufficient evidence without calling a provider.

If a model cites `R999` or returns a raw graph ID in place of a handle, the response is rejected. A valid `R2` shows which data the model could cite. The developer still checks the natural-language interpretation against the static evidence. Graph names and finding text are kept out of the model payload, reducing repository-driven prompt injection. A user's prompt can still contain sensitive data or malicious instructions. The constrained service provides no side-effecting tools.

See the [provider and security setup](development-workflow.md#optional-model-investigations).

A follow-up uses its conversation ID and the original scan ID. The service retains up to three prior questions in memory and can pass them within the context budget. Earlier model claims are excluded from the evidence. Reset deletes the conversation and associated job results. An expired or restarted server has no conversation history.
