# Architecture investigation

## Boundary

An optional private investigation package consumes one persisted scan and the existing graph query API. Core, CLI, and scan workers have no AI dependency. The server resolves the authorized scan before building an investigation. One investigation owns one question and one active snapshot. Optional comparisonScanId adds fixed baseline change counts after both scopes are checked. The preview, job and conversation bind both IDs. [ADR 0017](../adr/0017-local-structured-inference.md) Session state and results have bounded in-memory lifetimes.

```mermaid
flowchart LR
  UI[Dashboard] --> API[Authenticated local API]
  API --> Investigation[Investigation service]
  Investigation --> Tools[Scoped read-only graph tools]
  Tools --> Snapshot[One stored scan]
  Tools --> Retrieval[Lexical ranking and context budget]
  Retrieval --> Projection[Disclosure projection]
  Projection --> Provider[Optional provider adapter]
  Provider --> Validation[Structured response and citation validation]
  Validation --> UI
```

## Retrieval and evidence

Exact selected IDs outrank path, label, package, and diagnostic-rule matches. Use lexical terms and stable tie-breaking to rank matches. Retrieve bounded neighborhoods and findings through the graph and snapshot. An explicit empty match returns insufficient evidence. Scope checks reject mismatched scan IDs and validate identifiers against the snapshot before any graph operation.

Graph adjacency already represents dependency relationships and can answer structural questions deterministically. Lexical ranking gives explainable matches without embedding model downloads, external indexing, or a vector database. Synonyms, ambiguous identifiers, and evidence omitted by incomplete analysis can reduce recall.

## Model interface and disclosure

Adapters own protocol, output limits, timeout, cancellation, and safe error classification. Ollama accepts non-streaming `POST /api/chat` with a structured `format`. The hosted adapter targets the OpenAI Chat Completions protocol and explicitly selects JSON response behavior. Compatible implementations can differ in supported parameters. Tests use deterministic mock responses. [Ollama chat reference](https://docs.ollama.com/api/chat) · [OpenAI Chat API reference](https://developers.openai.com/api/reference/resources/chat)

An operator provisions any endpoint and credentials server-side. Requests cannot supply URLs or credentials. Loopback Ollama uses literal loopback addresses. Hosted endpoints require HTTPS and refuse redirects. Provider availability remains optional. External processing requires an explicit per-request disclosure step. Credentials stay out of responses, prompts, and snapshots.

Prompt construction uses a fixed instruction and a separately serialized data object. Repository strings can contain instructions or secrets and cannot confer authority. The initial disclosure projection uses opaque handles for graph entities and evidence and allowlisted relationship types. Validate the response at runtime and accept only handles actually included in the investigation context. Existence establishes provenance and scope. A person still evaluates whether that evidence supports the claim.

## Validation and operation

An investigation labels model-generated observations, static interpretations, recommendations, and limitations. Each substantive observation and interpretation requires evidence. A failed validation produces a fixed error without echoing model output. Preserve the stored scan status and partial-analysis warnings. The service has no filesystem tool, network tool, shell, SQL interface, or write operation. The only network capability is the selected configured provider adapter.

| Route under `/api/v1/ai`              | Purpose                                                                      |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| GET `/providers` and `/configuration` | Read safe provider metadata and limits                                       |
| POST `/disclosure-preview`            | Review an exact hosted payload and obtain a single-use, five-minute approval |
| POST `/investigations`                | Accept a scan-scoped asynchronous investigation                              |
| GET `/investigations/:id`             | Read its status or validated claims                                          |
| POST `/investigations/:id/cancel`     | Abort an active investigation and discard late output                        |

The service supports two simultaneous investigations and up to 32 transient jobs and conversations. Inactive records expire after 15 minutes. It aborts chat requests after 30 seconds by default (60 seconds for llama.cpp), with a 90-second outer job deadline. Local providers can use up to three allowlisted JSON tool requests and one final answer. Hosted providers use one approved request. Submit the previous `conversationId` with the original scan ID for a follow-up. Use GET or DELETE on `/conversations/:id` to read metadata or reset a conversation. Up to three earlier user questions can be included within the context budget. The browser polls current state and links validated citations to the fixed snapshot.

### System evidence and provider checks

The explicit llama.cpp configuration supports loopback /v1/models and /v1/chat/completions, schema-constrained output and buffered SSE. Adapter capabilities indicate configured protocol features. Successful inference is separate from model listing. A local metadata 503 permits one retry within the original deadline. No chat request is retried. The job telemetry object carries provider, model, durationMs, toolCalls, available aggregate usage and a fixed failure code. A failed job may include rule guidance with empty claims.

Local providers can request bounded system inventories, service port declarations and communication evidence. Tool responses omit raw repository strings and use opaque handles and fixed observation types. The model can ask for supporting evidence through existing citation handles but receives no raw source. The dashboard exposes the actual tool activities, evidence and plan review state. Hypotheses and alternatives require citations and are presented separately from observations.

`POST /api/v1/ai/providers/check` performs a bounded metadata check for the configured model without invoking inference or sending snapshot evidence. Ollama uses model listing, and compatible hosted providers use model retrieval on the configured origin. Service compatibility with metadata routes can vary. [Ollama model listing](https://docs.ollama.com/api/tags) · [OpenAI model retrieval](https://developers.openai.com/api/reference/resources/models/methods/retrieve)

Fix plans cover supported deployment, environment and package-policy findings. A fix plan does not provide a diff when source identity and freshness cannot be verified. [ADR 0016](../adr/0016-system-investigation-planning.md)
