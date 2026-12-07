# Repository intelligence

## Inputs and responsibilities

Core accepts a local repository path and the discovery file and depth limits and cancellation signal. Discovery enumerates metadata and evaluates a caller-supplied directory filter. Core loads repository-local ignore rules, classifies retained inventory, reads eligible manifests, and assembles the repository profile. CLI presents results and owns exit codes.

## Ignore policy

Apply root and nested `.gitignore` rules in parent-to-child and line order. Match case-sensitively on forward-slash paths on every platform. Support comments, blank lines, wildcards, directory rules, anchored patterns, and negation. Prune ignored parent directories. Mandatory discovery exclusions always win. Use the pinned `ignore` library for pattern matching. This models repository-local ignore rules without a Git index, global excludes, `.git/info/exclude`, or Git configuration. Git is not required.

Limit each ignore file to 64 KiB and 256 rules, the scan to 512 ignore files and 2,048 rules, and ignore scope to 64 directory levels. Limit individual patterns to 512 characters and 32 wildcard tokens. Malformed, oversized, or unreadable policies add a sanitized warning and fall back to inherited rules. A linked ignore file is rejected. There is no raw pattern output.

## Safe reading and detection

The bounded text reader accepts normalized repository-relative paths. Reject absolute paths, dot segments, alternate stream syntax, links, junctions, and non-regular files. Check path containment before and after opening, use no-follow and nonblocking open flags where supported, compare opened metadata with the validated entry, and read at most the caller's byte budget. Reject invalid UTF-8 and binary-looking text. Check cancellation between operations. Filesystem replacement races, mount points, hard links, and concurrent changes to a regular file limit these checks. They do not provide a filesystem sandbox or an atomic snapshot.

Classify files by filename and extension. Recognize declarations and test conventions before ordinary source. Aggregate counts and byte sizes by known syntax, including tests and declarations. These measures do not count lines of code. Read only eligible `package.json` files for package analysis, up to 256 manifests at 256 KiB each. Extract allowlisted package metadata, dependency names, workspace declarations, and version constraints limited to conventional version-range tokens for supported technologies. Ignore scripts, registry URLs, and unrecognized manifest fields. Skip npm aliases as technology evidence and leave unsupported version constraints unset. Workspace declarations are retained as patterns without expansion. Standalone workspace YAML is classified by filename and its contents are not parsed. The scanner does not install packages, resolve dependencies, or run repository code. Names and paths are identifiers supplied by the repository, so these field restrictions are not a general secret scanner.

## Profile and failures

Schema version 1 exposes root, overall and discovery statuses, discovery statistics, classified files, category counts, language and package inventories, workspace declarations, technology indicators, evidence references, and warnings. Each indicator cites the manifest, scope, dependency name and section. Its strength is `declared`. Declaration evidence does not establish actual source or runtime usage.

Analyze retained entries after partial discovery and preserve partial status. A cancelled scan retains available metadata and completed package results and stops further reads. Invalid manifests and analysis limits produce sanitized warnings and a partial result. Fatal discovery errors produce no profile. CLI JSON emits one profile with measured duration on stdout. Partial or cancelled scans also emit an error summary on stderr and exit 1. Invalid CLI usage exits 2.

## Acceptance

Fixtures verify nested ignore precedence, mandatory exclusions, path validation, linked and oversized file rejection, classification and language totals, multiple manifests, declaration evidence, partial and cancelled scans, and clean JSON output.
