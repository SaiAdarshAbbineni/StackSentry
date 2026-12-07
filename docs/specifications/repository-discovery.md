# Repository discovery

## Contract

Discovery accepts a nonblank local repository path and optional `maxFiles`, `maxDepth`, and `AbortSignal` values. It accepts ordinary directories with or without Git metadata. It returns the absolute root, a status of `completed`, `partial`, or `cancelled`, file records, warning records, and statistics. Each file record contains a repository-relative path with forward-slash separators, its extension including the dot or an empty string, and its size in bytes. Results use case-sensitive code-unit path ordering. Statistics count files, directories opened, entries examined, ignored entries by reason, and all warnings, including those beyond the retained sample.

## Traversal and limits

Normalize the root and validate its path components without accepting symbolic links or junctions. Walk directories iteratively using a stack. Open and enumerate one directory at a time, sort names, classify using metadata, and queue allowed child directories. Sort the final file records. Skip `.git`, `node_modules`, `dist`, `build`, and `coverage` directories and entries named `.env` or `.envrc` or prefixed by `.env.`, including templates. The exclusion policy is case-insensitive.

Default limits are 100,000 files and depth 64. The root is depth 0. File limits accept integers from 0 to 250,000 and depth limits accept integers from 0 to 256. Stop after detecting the first eligible file beyond the file budget. Skip child directories beyond the depth budget and continue other work. A fixed ceiling of 250,000 enumerated entries bounds directory buffering and ignored-entry work. When a directory cannot fit inside the remaining entry budget, discard its buffered entries to keep the retained inventory independent of enumeration order. Retain the first 100 warnings, and count all warnings.

## Errors and cancellation

Invalid options, invalid roots, missing roots, links in the root path, and unusable root directories reject with a typed error and a stable code. A child directory that cannot be read, missing or inaccessible child metadata, unsupported entries, and reached limits produce structured warning codes and a partial result. Warnings omit paths and raw OS messages. Policy exclusions count as ignored entries and allow a completed result. Check cancellation between operations. A cancelled result retains previously accepted metadata, takes precedence over partial status, and does not interrupt an in-flight OS call. Root validation still runs for a pre-aborted call.

## Boundaries and limitations

CLI calls core, and core delegates to discovery. Discovery uses Node filesystem and path APIs. The engine reads directory entries and file metadata. It does not open file contents, load configuration or modules from the target, launch processes, modify files, or make network requests. Entry checks skip links and recheck the resolved directory path around enumeration. These path-based checks are not atomic with filesystem operations. Concurrent replacement of path components can invalidate a check before a subsequent operation, and the scan is not a snapshot or a sandbox. Use a stable, trusted filesystem boundary when containment must be guaranteed. Mount points and hard links are not treated as symlinks. The implementation applies fixed name exclusions. Full Git ignore rules and secret classification are deferred.

Local verification covered Windows, including the junction fixture. Linux execution and the POSIX symlink fixture branch remain unverified. The repository profile can supply a directory filter for repository-local Git ignore rules, while the discovery walker itself keeps metadata-only filesystem operations. See the [repository intelligence specification](repository-intelligence.md).

## Acceptance

Directory enumeration compares pre- and post-enumeration filesystem identity as well as the resolved path. A replacement detected after opening discards the buffered entries and reports an unreadable child or a fatal root error. This check still leaves races between filesystem calls.

Controlled fixture tests verify empty and nested directories, metadata and path ordering, default exclusions, fatal root errors, symlinks and junctions, limits, cancellation, and recoverable child failures. The CLI reports real counts and elapsed time on stdout. A partial or cancelled scan also emits a stderr summary and exits with code 1.
