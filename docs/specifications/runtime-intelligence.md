# Proposed runtime observation v1

All routes below are proposals under the authenticated loopback API at `/api/v1/runtime`. Reject unknown fields. Repeat repository authorization on every operation. Consent is per session and per import.

| Operation                            | Request and result                                                                                                                                                                                  |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST sessions                        | Require repositoryId, scanId, UTC start and end, expiresAt, explicit instance-to-service bindings and affirmative consent. Return a random session ID and revision.                                 |
| POST sessions/{id}/batches           | Require schemaVersion 1, unique batchId, import consent, coverage and events. Return accepted counts or an atomic error. Replaying identical bytes is idempotent. A conflicting digest returns 409. |
| GET sessions/{id}/comparison         | Return paged static and observed edge references, correlation state, coverage, gaps and uncertainty.                                                                                                |
| GET sessions/{id}/evidence/{eventId} | Return one sanitized observation within the session. Expired sessions return 410 until purged.                                                                                                      |
| DELETE sessions/{id}                 | Revoke immediately, purge all session records and return 204.                                                                                                                                       |

An event has a unique opaque ID, UTC timestamp, caller and receiver instance IDs, protocol enum, outcome enum and integer duration in milliseconds. Instances distinguish service, process start identity and deployment. Coverage includes observed instances, declared sampling fraction or unknown, dropped count and missing time intervals. Exclude raw URLs, query strings, headers, credentials, environment values, payloads, stack traces and executable commands.

Proposed ceilings are 1 MiB and 5,000 events per batch, 50,000 events per session, a 24-hour observation window, seven-day maximum retention and 100 rows per page. Reject out-of-window events, invalid reference IDs and unsafe integers. Return 413 for size limits, 400 for invalid schema and 403 for unauthorized roots. Roll back a batch on any error.

## Independent fixture oracles and task order

1. Write contract fixtures before building the importer. A declared A → B with two observations must retain both event IDs and one ordered aggregate. B → A is distinct. An idle declared edge remains unobserved. A dropped interval yields uncertain coverage.
2. Add negative fixtures for PID reuse, colliding names, unknown instances, cross-repository IDs, expired sessions, malicious strings, unexpected payload fields, conflicting retries and oversized batches. Assert unchanged static snapshot bytes after success and failure.
3. After owner approval implement pure validation, then migrations and transaction recovery, authorization and expiry, correlation and comparison, then the API and dashboard. Test interrupted imports and concurrent revocation. Benchmark 1, 5,000 and 50,000 events for throughput, peak memory and cleanup time on both platforms.
