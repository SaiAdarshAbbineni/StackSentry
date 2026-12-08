# Loopback API

The SS-080–087 API uses Fastify 5.12.8 and its built-in JSON Schema validation on Node 22. Runtime request schemas cover shape, types, and limits. Route types carry those shapes internally. The server is a separate workspace from core.

## Trust boundary

The server binds to `127.0.0.1` and derives the expected Host and same-origin URL from the bound port. It rejects mismatching Host, Origin, and cross-site request metadata. All protected calls require an opaque high-entropy bearer token provisioned through a private file. The dashboard accepts it explicitly and holds it in memory, outside URLs, logs, and HTML. It uses authenticated Fetch streaming for SSE so it can send an Authorization header.

Repository registration permits only absolute directories under operator-approved roots and revalidates canonical paths. Default to an empty allowlist. Storage rejects locations containing the application database. Discovery and the bounded reader revalidate paths before operating on target data. Exclude credentials and raw source from API responses. Error payloads use fixed codes and messages.

## REST contract

All routes below are prefixed by `/api/v1`.

| Resource                   | Methods and behavior                                                                                                    |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `/health`                  | GET liveness only, with no repository or job data                                                                       |
| `/repositories`            | GET bounded list, POST registration body `{ root }`                                                                     |
| `/repositories/:id`        | GET registration, DELETE stored metadata when no job is active                                                          |
| `/scans`                   | GET descending history with a sequence cursor, POST `{ repositoryId, maxFiles?, maxDepth? }` and return 202 immediately |
| `/scans/:id`               | GET durable state, DELETE terminal job and its result                                                                   |
| `/scans/:id/cancel`        | POST cancellation, with persisted terminal state reported separately                                                    |
| `/scans/:id/report`        | GET projected report and stage metadata                                                                                 |
| `/scans/:id/graph`         | GET a bounded graph page with explicit truncation                                                                       |
| `/scans/:id/findings`      | GET bounded findings with selected evidence                                                                             |
| `/scans/:id/events`        | GET authenticated stream with initial durable status and live transitions                                               |
| `/scans/:id/nodes/:nodeId` | GET node; dependency, dependent, and impact suffixes delegate to the graph                                              |

Errors use `{ error: { code, message } }`. Use 400 for invalid input, 401 for missing or invalid token, 403 for denied browser contexts or paths, 404 for missing records, 409 for incompatible state, 413 for oversized input, 429 for exhausted capacity, and 500 for unexpected failures. Bodies are limited to 16 KiB. Lists default to 50 entries and cap at 100. Graph responses cap nodes, edges, and traversal results independently.

The node routes also expose `/transitive` for bounded dependency and dependent distances and `/cycles` for stored cycle findings associated with a node. Returned page limits and evidence limits are independent. The graph orders package and module nodes first.

## Live events

Use versioned envelopes with scan identity, timestamp, status, and optional sanitized stage progress. Send the current durable state when connecting and close on a terminal state. Send heartbeats while open. Close slow connections instead of buffering arbitrarily. Bound simultaneous subscribers and remove listeners when clients disconnect. Reconnection refreshes current state without replaying every lost event or inventing percentages.

## Continuous analysis and investigations

POST `/scans` accepts `mode` as `full` or `incremental`. An omission selects full mode. GET `/scans/:id/report` includes the selected mode and worker cache statistics for new results.

GET `/repositories/:id/monitoring` reports session mode, watch health, pending reconciliation, and the latest completed or active scan. POST to the `/start`, `/stop`, `/pause` and `/resume` suffixes to control monitoring. Monitoring uses the scheduler and does not reopen automatically after restart. GET `/scans/:id/compare?target=<scan-id>` compares two scans owned by the same authorized repository. Use `offset` and `limit` to page changes. Incomplete or incompatible input returns a reason without semantic change counts.

Provider discovery, exact disclosure preview, tool execution bounds, and conversation continuation use the [investigation API](ai-intelligence.md#validation-and-operation).
