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

## Optional model boundary

The investigation routes use the existing Host, Origin and bearer controls, verify the scan registration against the current root list, and restrict each investigation to that historical snapshot. Hosted processing needs both startup opt-in and a single-use approval bound to a preview. The server refuses HTTP redirects. Ollama is restricted to literal loopback endpoints. A configured external endpoint is trusted by the operator. The service does not independently control its DNS resolution or reachability.

Provider prompts omit repository strings, paths, credentials, and raw evidence bodies. An allowlist admits only static relationship kinds, diagnostic rule names, and numeric summary data. Even opaque topology and counts can be confidential. The free-form user question is screened for common credential and path patterns and appears verbatim in the consent preview. Arbitrary sensitive text cannot be reliably detected. Keep confidential details out of questions.

Local model tools use the server's allowlist and handle mappings. Model-supplied paths, repository IDs and extra arguments are rejected. Hosted continuations bind each approval to the exact refreshed payload, including any previous questions and the conversation identity. A hosted tool response fails without sending additional data. Conversations expire after 15 minutes of inactivity and can be deleted. Local model software still controls retention of data it receives.

Worker cache contents can include identifiers, relative paths, imports, configuration references and endpoint literals. Cache objects remain in the thread, clear when the registration changes, and stay out of SQLite and model context. The memory budget estimates serialized data size. Worker threads share the host process address space.

Monitoring adds directory handles only after scoped discovery and canonical path verification. Recursive traversal stays under discovery's budgets. Native notifications can be dropped during change bursts or directory replacement. Missing names, overflow and periodic reconciliation schedule new scans. A filesystem race between verification and binding remains possible. State and notifications omit event names from API responses.

The service bounds model calls, supports cancellation, and validates citations against the authorized scope. The browser renders questions and generated interpretations as text. Provider credentials live in the server process environment and are absent from snapshots and API configuration responses. Local or external model software can retain requests under its own policies. Source files remain read-only and the model has no filesystem, network, SQL, or shell tool.

Infrastructure analysis reads discovered configurations under the same repository trust boundary. YAML input is bounded before structure is composed. Aliases, explicit tags, merge syntax, and unsafe build contexts do not resolve. Environment file contents and commands are never opened or interpreted. System views still expose local names and paths to authorized users. The CLI's `--redacted` summary omits these strings. Full legacy reports can carry sensitive values and need deliberate handling.

A deployment selection and service binding can refer only to discovered inputs. Policy paths, network names, alias lists, and configured binding counts are validated and bounded. A binding never expands the scan root or executes a target entry point. Unsupported network or startup configuration can suppress a diagnostic. SQLite validates references for the optional deployment projection. AI receives allowlisted rule names and opaque evidence IDs under the existing consent controls. Static hostnames and module paths remain available in authorized local views.
