# Monitoring and snapshot comparison

```mermaid
flowchart LR
    Event[Directory notification] --> Pending[Bounded pending hints]
    Tick[Periodic reconciliation] --> Pending
    Pending --> Debounce[300 ms debounce]
    Debounce --> Queue[Existing SQLite scan queue]
    Queue --> Worker[Repository-scoped worker cache]
    Worker --> Snapshot[Stored immutable scan]
    Snapshot --> Compare[Same-repository comparison]
```

Start with [monitoring.ts](../../apps/server/src/monitoring.ts). Monitoring starts only after an authenticated operator enables a registered root. [Directory discovery](../../packages/core/src/watchable-directories.ts) supplies canonical candidates and inherits the scan's Git ignore policy. Open at most 128 nonrecursive watches per repository and monitor at most four repositories. A separate coverage indicator marks a partial watch set as degraded.

Debouncing waits briefly for related changes before submitting a job. Coalescing means one job may reconcile many writes. The pending set holds up to 256 names. Missing names, watcher errors and overflow request a fresh directory inventory. A five-minute reconciliation period covers changes that native events may miss. While a scan is already active, pending changes wait for a follow-up using the same durable scheduler. Global queue capacity can delay reconciliation. An ordinary change never executes repository code.

Pause releases watchers and leaves already submitted scans under normal job control. Resume rebuilds the watch set. Stop and process shutdown release handles. Monitoring preferences are session-only and start stopped after restart. Stored snapshots remain available, and persisted job recovery follows the existing rules. Filesystem signals cannot establish an atomic view, and a completed snapshot can already be stale.

[Snapshot comparison](../../apps/server/src/snapshot-comparison.ts) compares stable graph IDs, relationship properties, and findings. A uniquely identifiable finding uses its rule, rule version, and entity set to match a change to evidence. If either side is partial, the comparison yields a reason and no added or resolved counts. A rename usually removes one path identity and adds another. Comparison ignores report timings. The API authorizes both stored scans and requires the same repository.

In the dashboard, enable monitoring under **Repositories**. Edit a fixture and wait for a subsequent completed scan. Under **Architecture changes**, select two snapshots from the most recent 100 stored jobs. The comparison links to entities in the matching before or after snapshot. Historical views remain pinned when monitoring adds new results.

At startup, reconciliation begins immediately. The monitor first tries to install a watch set, then submits an authorized initial scan. Watch registration can fail independently and leave the health degraded. Installed handles are closed on failed replacement or pause, and callbacks from retired watch sets are ignored. Change bursts still use the debounce timer. The state-machine test injects a watch set and advances a virtual clock. The native integration test waits for the public monitoring state to show that watchers and an initial job are ready before writing files.
