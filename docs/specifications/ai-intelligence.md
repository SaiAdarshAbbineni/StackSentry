# Architecture investigation

## Boundary

An optional private investigation package consumes one persisted scan and the existing graph query API. Core, CLI, and scan workers have no AI dependency. The server resolves the authorized scan before building an investigation. One investigation owns one question and one fixed snapshot. Session state and results have bounded in-memory lifetimes.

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

The service supports two simultaneous investigations and up to 32 transient jobs and conversations. Inactive records expire after 15 minutes. It aborts production HTTP requests after 30 seconds by default, with a 90-second outer job deadline. Local providers can use up to three allowlisted JSON tool requests and one final answer. Hosted providers use one approved request. Submit the previous `conversationId` with the original scan ID for a follow-up. Use GET or DELETE on `/conversations/:id` to read metadata or reset a conversation. Up to three earlier user questions can be included within the context budget. The browser polls current state and links validated citations to the fixed snapshot.
