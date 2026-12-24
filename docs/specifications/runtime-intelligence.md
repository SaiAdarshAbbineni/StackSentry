# Runtime observation v1

[ADR 0018](../adr/0018-runtime-observation-sessions.md) approves expiring sessions, explicit service mapping and import consent. Use the authenticated loopback API. The implemented base is `/api/v1/runtime/{scanId}/sessions`. A completed scan with a system model must belong to the authorized repository. Repeat the scan ID in the creation body to guard against unintended selection.

| Method and suffix                              | Behavior                                                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET or POST base                               | List active session IDs or create a session with a random ID and revision 0                                                                       |
| GET /{id}                                      | Summary including bindings, window, expiry, policy and counts                                                                                     |
| POST /{id}/batches                             | Validate all events before atomic append. An identical serialized JSON replay returns the same revision. A changed batch with that ID returns 409 |
| GET /{id}/graph or /comparison                 | Observed edges or overlay including unobserved declarations                                                                                       |
| GET /{id}/findings, /observations or /coverage | Paged rule results, normalized observations or per-batch coverage                                                                                 |
| GET /{id}/evidence/{eventId}                   | Event with computed duration                                                                                                                      |
| POST /{id}/investigate                         | Local provider only, JSON object with question. Recheck ownership and revision on completion                                                      |
| DELETE /{id}                                   | Revoke and remove the session and its evidence                                                                                                    |

Pages accept offset and limit (default 50, maximum 100) and return items, total and next. Restart pagination after a revision change. Invalid metadata returns 400, unauthorized roots 403, absent or wrong-scan sessions 404, expired sessions 410 until purged and oversized batches 413. Sessions expire within seven days of creation. Cleanup runs on storage startup, session creation and every minute while serving. Removing a snapshot cascades to sessions.

## Required inputs

Use [the fixture generator](../../tools/runtime-scenario.mjs) for runnable examples. All times are UTC Unix milliseconds unless stated. IDs are 1–64 ASCII letters, digits, underscores or hyphens. Submit only sanitized opaque values. Unknown fields are forbidden.

- Creation requires schemaVersion 1, repositoryId, scanId, consent true, synthetic boolean, start, end, expiresAt, instances, thresholdMs and allowed. The window must be in the past and at most 24 hours. Each of 1–64 instances has a unique id, process start time started and service. Bind to a unique declared Compose service name or use null for unresolved identity. Never reuse an instance ID for a restarted process. Set thresholdMs to null or 1–86400000. Set allowed to null for no policy or an array of up to 128 ordered instance ID pairs. An empty list denies every pair.
- A batch requires schemaVersion 1, consent true, batchId, coverage and exactly one of events or resourceSpans. Coverage requires sampling (fraction above zero through one or null), dropped (nonnegative integer) and gaps (up to 128 start/end pairs inside the session). Maximum 1 MiB, 5,000 events per batch, 128 batches and 50,000 events per session. Storage caps each serialized session at 32 MiB and permits 64 sessions per database subject to its existing space limit.
- Each event requires id, traceId, spanId, from, to, method, route, port, status, start and end. Optional parentSpanId cannot equal spanId. Event IDs and trace/span pairs must be unique within a session. Both mapped or explicitly unresolved instances must exist for the entire request. Report the destination service port (1–65535), HTTP status (100–599) and uppercase GET, HEAD, POST, PUT, PATCH, DELETE or OPTIONS. Use only path templates up to 128 characters with lowercase alphabetic segments (up to 24 characters including optional underscores and hyphens) or {id}. No raw URLs, queries, headers, bodies or stack traces. Never put sensitive data in accepted fields.

## Restricted OpenTelemetry JSON

Use resourceSpans in the same batch envelope. This subset requires a sanitized export. General collector payloads are unsupported. The [contract test](../../packages/runtime-intelligence/test/runtime.test.ts) includes a complete client span.

Each resourceSpans entry has resource.attributes containing only service.instance.id and scopeSpans containing objects with spans. Each span must supply kind 3 (client), lowercase nonzero hex traceId (32 digits), spanId (16), optional parentSpanId (16), decimal string startTimeUnixNano and endTimeUnixNano, and attributes. Nanoseconds truncate to milliseconds. Require exactly these attribute keys using OpenTelemetry key/value objects.

- stringValue for peer.service.instance.id (explicit application convention), http.request.method and http.route. Resource service.instance.id also uses stringValue.
- intValue as decimal strings for http.response.status_code and server.port.

No span names, resource labels, additional attributes, parent inference or server-span duplication. The derived event ID joins trace and span IDs with an underscore.

## Measurement and interpretation

Group by ordered process pair across the entire window. Count statuses 400–599 as HTTP errors. Divide errors by observed requests only. Median averages the middle observations for even samples. Nearest-rank p95 uses rank ceil(0.95 × n). Require at least 20 samples and strictly exceed the configured threshold for a latency finding. Small samples, retries and sampling bias limit interpretation. Missing calls never establish absence.

Match explicit service pairs against declared COMMUNICATES_WITH edges. An unmatched bound pair is runtime-only. Unresolved identity is ambiguous. The discrepancy rule compares a destination port with a single declared TCP target. Review proxies and overrides separately. A mapped 5xx is a communication error indicator. An explicit policy can independently flag an unlisted instance pair. Each rule emits one representative event per affected pair with the pair sample count. No rule identifies a root cause.
