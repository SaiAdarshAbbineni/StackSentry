# Local platform threat model

The platform separates target data from application state. The API and dashboard use a same-origin loopback deployment. The browser holds a locally provisioned bearer token in memory.

| Boundary              | Control or requirement                                                                                                        | Residual risk                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Browser to API        | Loopback binding, exact Host and Origin validation, explicit bearer token, no wildcard CORS, no ambient cookie authentication | Local programs with access to the browser or token can act with that user's authority |
| API to repositories   | Opt-in canonical root allowlist, bounded input, no raw file or command endpoint                                               | Filesystem mounts and concurrent entry replacement require trust in the host boundary |
| Jobs to workers       | Bounded FIFO capacity, isolated event loop, bounded result protocol, cooperative cancellation and forced exit                 | Worker threads share a process and are not an operating system sandbox                |
| Workers to storage    | Coordinator-only writes, parameterized SQL, foreign keys, atomic snapshots, finite storage budgets                            | SQLite remains unencrypted, and existing directory permissions are inherited          |
| Evidence to UI        | Stored projection excludes literal endpoint labels and raw extraction results; UI must render repository-derived text as text | Paths and identifiers can themselves contain sensitive data                           |
| API output and events | Fixed errors, bounded response sizes, no credentials in URLs or logs, authenticated SSE with subscriber cleanup               | Slow consumers may miss stage events and must refresh durable state                   |

Keep the SQLite database and its coordinator lock on a local filesystem with reliable locking. Unix creation requests private file and directory permissions. Windows uses the configured directory ACL. Existing CLI report behavior is independent of the platform projection. The M4 report-sharing restrictions remain relevant to that output.
