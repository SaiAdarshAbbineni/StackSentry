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

The investigation routes use the existing Host, Origin and bearer controls, verify the scan registration against the current root list, and restrict graph and diagnostic tool access to the active historical snapshot. A user-selected baseline adds comparison counts only. Both snapshots require authorization and same-repository checks. Baseline scope is bound to conversations and disclosure approvals. Removing either scan blocks subsequent result reads. Hosted processing needs both startup opt-in and a single-use approval bound to a preview. The server refuses HTTP redirects. Ollama and llama.cpp are restricted to literal loopback endpoints. Operators must select a local-only runtime without an external relay. A local listener is not evidence of where inference actually runs. A configured external endpoint is trusted by the operator. The service does not independently control its DNS resolution or reachability.

Provider prompts omit repository strings, paths, credentials, and raw evidence bodies. An allowlist admits only static relationship kinds, diagnostic rule names, and numeric summary data. Even opaque topology and counts can be confidential. The free-form user question is screened for common credential and path patterns and appears verbatim in the consent preview. Arbitrary sensitive text cannot be reliably detected. Keep confidential details out of questions.

Local model tools use the server's allowlist and handle mappings. Model-supplied paths, repository IDs and extra arguments are rejected. Hosted continuations bind each approval to the exact refreshed payload, including any previous questions and the conversation identity. A hosted tool response fails without sending additional data. Conversations expire after 15 minutes of inactivity and can be deleted. Local model software still controls retention of data it receives.

Worker cache contents can include identifiers, relative paths, imports, configuration references and endpoint literals. Cache objects remain in the thread, clear when the registration changes, and stay out of SQLite and model context. The memory budget estimates serialized data size. Worker threads share the host process address space.

Monitoring adds directory handles only after scoped discovery and canonical path verification. Recursive traversal stays under discovery's budgets. Native notifications can be dropped during change bursts or directory replacement. Missing names, overflow and periodic reconciliation schedule new scans. A filesystem race between verification and binding remains possible. State and notifications omit event names from API responses.

The service bounds model calls, supports cancellation, and validates citations against the authorized scope. The browser renders questions and generated interpretations as text. Provider credentials live in the server process environment and are absent from snapshots and API configuration responses. Local or external model software can retain requests under its own policies. Source files remain read-only and the model has no filesystem, network, SQL, or shell tool.

Infrastructure analysis reads discovered configurations under the same repository trust boundary. YAML input is bounded before structure is composed. Aliases, explicit tags, merge syntax, and unsafe build contexts do not resolve. Environment file contents and commands are never opened or interpreted. System views still expose local names and paths to authorized users. The CLI's `--redacted` summary omits these strings. Full legacy reports can carry sensitive values and need deliberate handling.

A deployment selection and service binding can refer only to discovered inputs. Policy paths, network names, alias lists, and configured binding counts are validated and bounded. A binding never expands the scan root or executes a target entry point. Unsupported network or startup configuration can suppress a diagnostic. SQLite validates references for the optional deployment projection. AI receives allowlisted rule names and opaque evidence IDs under the existing consent controls. Static hostnames and module paths remain available in authorized local views.

## Isolated correction boundary

The same loopback bearer guards history, plans and actions. A token holder is an operator. Do not share credentials. The browser submits a finding ID and scoped decisions, never replacement bytes, paths or commands. Exact hosted disclosure controls still apply to investigations. Runtime data stays local. Patch content is never sent to a model by this flow.

Trust the host, SQLite file, process account and private temporary parent. OS permissions on Windows are inherited. Authorized root files may contain embedded secrets despite path filtering. Inspect the complete file list before allowing temporary copies. No whole-tree copy, target execution, Git operations or automatic deletion of unexpected files. Reject changed fingerprints and scoped state conflicts. Path checks and unlink are separate system calls, so hostile same-user directory swaps remain a risk. The database and temporary copies have independent lifetimes. Preserve the database until rollback is complete. See [recovery](../engineering/remediation-walkthrough.md).

## Advanced static observations

Configuration paths can only select existing inventory entries. No compiler host, executable extends, project plugin, package install, database connection or container runtime is invoked. Config and symbol traversal limits bound work. Oversized, missing or ambiguous inputs can lose coverage. Same-user filesystem races remain possible under the existing reader.

Names, module paths, route templates, policy scopes and model identifiers can contain sensitive text. Keep local storage and the bearer private. The new investigation projection uses opaque handles, fixed categories and numbers. Hosted disclosure still requires the exact approved payload. Never put credentials in names or questions. No additional edit strategy is authorized by this projection.

## Developer workflows

Use a trusted local Git binary, object store, OS account and temporary directory. The adapter reads local commits and isolated metadata without inheriting hooks, command filters, external diffs or credential helpers. It refuses linked object directories and alternates. Path checks and repeated directory identity checks cannot prevent every concurrent substitution. Malicious object decompression, index parsing and host resource exhaustion remain possible. Do not use a hostile Git installation or externally writable object store. Temporary trees include ordinary tracked bytes. Crash recovery may require private cleanup.

The editor targets only http://127.0.0.1:4318, rejects redirects and remote windows, requires workspace trust and scan approval and keeps the token in VS Code SecretStorage. Ensure your service owns that port before connecting. A local process that impersonates the server could capture a token. Disconnect clears the editor copy. Rotate the server credential separately. Problems and output channels can reveal relative paths and model responses. File identity checks are advisory against local races. Operator control of the service and allowed roots remains necessary.

Review output excludes raw source, absolute roots, literal routes and configuration values by projection. Paths, branch names and hashes still reveal metadata. Inspect before disclosure. Require independent review for policy, analyzer pins and workflow changes. CI does not invoke the model. Never run contributor code in a privileged job. Keep optional reports off external systems until separately approved. The workflow example never invokes remediation.

## Product review surfaces

The workspace route returns the operator's allowlist to the authenticated local user. Protect the bearer as access to every registered root. Do not share settings screenshots. A demo generates an ephemeral token outside its copied fixture. Use a private OS profile and temp directory. Forced termination can leave files behind. Browser history entries can retain opaque selection IDs. A reload needs fresh authentication.

Git comparison defaults off. Require explicit operator enablement, a trusted Git executable and object store, an authenticated registered root, user consent and full commit IDs or HEAD. A bounded worker reads local objects. The worker is a scheduling boundary, not a security sandbox. Cooperative cancellation and root rechecks cannot exclude every race. Never enable the option for unknown local object stores. Treat sanitized previews as confidential until reviewed. No upload is performed.

Consent for policy review permits a bounded current configuration read. Compare file identity and digest with the latest scan before displaying declarations. A changed or missing fingerprint requires a fresh scan. Policy text and filenames are untrusted data. The editor independently validates local workspace membership, current scan and evidence location. Timestamp and canonical-path checks cannot prove atomic file identity at open time.

## Candidate boundaries

The local text reader rejects files with multiple hard links. It compares file identity before opening and after reading, then rechecks the canonical pathname before decoding. This can omit valid linked inputs. These operations are separate filesystem calls. A malicious local writer, mount substitution or filesystem with weak identity semantics remains a risk. Use a stable private copy when other principals can write to an input.

The authenticated operations endpoint provides only process-lifetime aggregates and internal failure codes. Health remains minimal. Session expiry clears visible runtime details, with independent access checks in the API. Suspended browser timers can delay presentation updates. Isolated rollback now checks POSIX directory privacy in addition to identity. On Windows a private user temp ACL remains an operator responsibility.

Build from a clean, trusted checkout and pinned dependencies. Archive checksums must arrive through a trusted channel. Never run an unknown candidate on the strength of a sidecar checksum alone. Keep archives outside the repository and never publish the contents of local storage.
