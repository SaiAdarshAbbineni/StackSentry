# ADR 0008. Bounded local scan workers

**Accepted by owner on 2026-12-24, within the documented scope.**

Use a single local coordinator with a SQLite FIFO queue and a bounded pool of one worker thread per running scan. Workers execute the existing core pipeline and return a bounded persistence projection. The coordinator alone writes terminal job records and result snapshots. Core stays independent of jobs and storage.

Reject duplicate active scans per repository. Cancellation is cooperative, with forced termination after a bounded grace interval and no retained in-flight snapshot. Restart recovery changes abandoned running attempts to interrupted.

Running analysis on the coordinator would block HTTP during parsing. Process isolation would cost more startup and protocol work. Worker threads separate the event loops while sharing a process and incur structured-clone overhead. A companion SQLite write lock rejects a second scheduler for the same database.
