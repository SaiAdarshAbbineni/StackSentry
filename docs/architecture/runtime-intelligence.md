# Runtime intelligence design

**Proposed M11.** Start with operator-imported structured events. This keeps collection outside the scanner and removes any need for elevated access, packet capture, process startup or termination. See the [contract](../specifications/runtime-intelligence.md) and [ADR 0018](../adr/0018-runtime-observation-sessions.md).

## Evidence flow

1. The authenticated operator chooses an authorized repository, immutable completed scan, time window, retention period and permitted service bindings. Create an empty session. Require separate approval to import a batch.
2. The API validates a bounded JSON envelope, computes a batch digest, and checks repository access again before committing. Reject unsupported fields and duplicate event IDs with different contents. No trace file paths or network fetches enter the importer.
3. Index static service IDs in a map. Resolve each session-scoped process instance by explicit service instance binding and deployment identity. A PID can be reused and a service name can collide. Preserve ambiguous, unknown and stale identities without attaching them to an arbitrary node.
4. Aggregate events by ordered endpoint pair, operation category and time bucket. Retain first and last time, count, outcome counts and evidence IDs. With V static services and E events, indexing and grouping take expected O(V + E) time and bounded O(V + E) space. Page results by stable bucket and edge IDs.
5. Store sessions, authorized bindings, batches, events and derived edges in separate SQLite tables keyed by repository, scan and session. Use foreign keys, transaction rollback and cascade deletion. Deny reads at expiry even if physical cleanup has not run. Purge on restart and periodically. Avoid copying events into permanent reports or model context.

## Interpretation

Keep the static graph immutable. Overlay observed edges on demand and present separate declared, potential, observed, observed-only and unobserved states. Show window, sampled processes, gaps, drop counts and unknown sampling rates. An unobserved relationship can reflect an idle path or missing instrumentation. An observed-only edge suggests an investigation into topology or coverage.

A runtime advisory must cite its session, event IDs, time window, correlation method and any relevant static handles. Reject a static comparison after the underlying scan is deleted or authorization changes. The dashboard should expose consent, coverage, uncertainty, revocation and deletion in the same view as the overlay.
