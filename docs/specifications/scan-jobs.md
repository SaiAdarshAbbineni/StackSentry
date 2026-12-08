# Local scan jobs

## Lifecycle and transactions

A scan job references a registered repository and validated discovery limits. Submissions persist with a monotonically increasing sequence. The scheduler claims the oldest queued sequence and transactionally records a running attempt. Valid transitions are `QUEUED → RUNNING → COMPLETED | PARTIAL | FAILED | CANCELLED | INTERRUPTED` and `QUEUED → CANCELLED`. Terminal rows are immutable apart from deletion. A retry submits a new job and no longer rewrites an older attempt.

Use one authoritative scheduler process per database. A companion SQLite file holds a write transaction throughout the scheduler lifetime, so a second coordinator cannot recover active jobs owned by the first. The operating system releases the lock on process exit. Startup converts running jobs and their attempts to interrupted and resumes queued work. Storage must use a local filesystem with reliable file locking. The scheduler rejects another queued or running job for the same repository and enforces a default queue bound of 32.

## Worker model

Each running job has a worker thread. Default concurrency is one and the supported range is one to four. Worker threads keep synchronous AST parsing off the coordinator event loop. Running core on the coordinator would block lightweight requests. Child processes would add another process protocol and more startup cost. No distributed queue is required.

The worker receives a registered root, scan configuration, and a cancellation command. It reports sanitized stage events and a bounded persistence projection. The projection omits raw source, literal route and client values, complete static extraction payloads, and absolute target paths. The root remains associated with repository registration. Graph nodes and edges reference a shared evidence catalogue. A copied result incurs structured-clone cost proportional to its payload. Workers cannot write the database and do not execute target code.

Classify unexpected worker exit, invalid messages, and storage failures without returning raw errors. Finalize from a validated terminal message or unexpected worker exit, then release capacity. A successful slot remains idle for reuse. Result writing and terminal status share an atomic storage transaction.

## Cancellation and shutdown

Queued cancellation needs no worker. Running cancellation requests cooperative abort. Its terminal status remains cancelled even if a successful result arrives afterward. A scan deadline requests cancellation and records a timeout failure. After a two-second grace period the scheduler may terminate an unresponsive worker. Forced termination discards its in-flight result. No target writes or worker-owned database transaction require recovery.

On graceful stop, stop claiming jobs, request cancellation for active work, and wait for all owned workers to exit. Durable queued jobs remain for the next process. Progress events report stage boundaries and real stage durations. They do not provide an exact progress percentage or contain repository data.
