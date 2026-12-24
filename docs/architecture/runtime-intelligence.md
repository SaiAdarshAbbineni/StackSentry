# Runtime intelligence design

**M11 first implementation.** Start with operator-imported structured events. This keeps collection outside the scanner and removes any need for elevated access, packet capture, process startup or termination. See the [contract](../specifications/runtime-intelligence.md) and [ADR 0018](../adr/0018-runtime-observation-sessions.md).

## Evidence flow

1. The authenticated operator chooses an authorized repository, immutable completed scan, time window, retention period and permitted service bindings. Create an empty session. Require separate approval to import a batch.
2. The API validates a bounded JSON envelope, computes a batch digest, and checks repository access again before committing. Reject unsupported fields and duplicate event IDs with different contents. No trace file paths or network fetches enter the importer.
3. Index static service IDs in a map. Resolve each session-scoped process instance by explicit service instance binding under a single session and unique service name. A PID can be reused and a service name can collide. Preserve ambiguous, unknown and stale identities without attaching them to an arbitrary node.
4. Group HTTP events by directed instance pair across one session. Sort durations within each group to calculate percentiles. Each append rebuilds aggregates with O(E log E) worst-case time and O(E) additional space. Page results by offset within one revision.
5. Store bindings, batches, events, findings and derived edges as a versioned session document in runtime_sessions under a scan foreign key. The single transaction simplifies rollback at the cost of rewriting the bounded document. Use foreign keys, transaction rollback and cascade deletion. Deny reads at expiry even if physical cleanup has not run. Purge on restart and periodically. Only bounded aliased summaries enter local model context. No hosted runtime disclosure is supported.

## Interpretation

Keep the static graph immutable. Overlay observed edges on demand and present correlated, ambiguous, runtime-only and unobserved states for explicit static communication contracts. Show window, sampled processes, gaps, drop counts and unknown sampling rates. An unobserved relationship can reflect an idle path or missing instrumentation. An observed-only edge suggests an investigation into topology or coverage.

A runtime advisory must cite its session, event IDs, time window, correlation method and any relevant static handles. Reject a static comparison after the underlying scan is deleted or authorization changes. The dashboard should expose consent, coverage, uncertainty, revocation and deletion in the same view as the overlay.
