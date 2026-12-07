# ADR 0003. Repository discovery boundary

**Status** Accepted for the decisions listed below.

**Approval reference** Project owner's ADR 0003 review instruction.

## Accepted decisions

- Keep discovery in a dedicated private package behind core. The CLI calls core and owns presentation.
- Traverse directories with iterative depth-first search using an explicit stack and sequential asynchronous filesystem operations.
- Discover repository entries and file metadata without opening file contents.
- Bound file count, directory depth, examined entries, and retained warnings. A traversal limit that prevents discovery yields a partial result.
- Support cooperative cancellation through `AbortSignal`. The walker checks between operations and returns collected metadata with a cancelled status.

## Alternatives and consequences

Embedding discovery in core would reduce workspace setup. A separate package isolates filesystem access and lets other analysis components consume the inventory contract. Sequential traversal simplifies deterministic ordering, cancellation, and open-handle limits.

## Open hardening and verification

- Filesystem containment is best effort. Path validation, enumeration, and metadata calls occur separately. Concurrent renames or replacements can change what a checked path resolves to before the next operation. Stronger containment and race-case testing remain open.
- Discovery always applies built-in name exclusions. The repository profile supplies scoped `.gitignore` rules through a caller-provided filter. Git index and external exclude sources remain outside the supported policy. See [ADR 0004](0004-repository-intelligence.md).
- Local verification covered Windows, including junction exclusion. Linux execution and POSIX symlink behavior still require verification.

See the [discovery specification](../specifications/repository-discovery.md) for the current contract.
