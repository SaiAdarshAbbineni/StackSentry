# Static analysis

## Boundary and contract

Core supplies classified source paths, discovered path names, package metadata, inventory completeness, and a bounded text callback. The engine has no filesystem host. Core uses the same safe reader used by profiling, without exposing source contents in the result. Supported inputs are JS, JSX, TS, TSX, MJS, CJS, MTS, CTS, and TypeScript declaration variants. Tests and JavaScript or TypeScript configuration modules may be parsed as source. No configuration code runs.

The versioned result records parsed modules, imports, exports, declarations, Express server indicators, HTTP client indicators, configuration references, sanitized warnings, and completion statistics. Source evidence includes the repository-relative file path and a 1-based start and exclusive end line and column. Columns count UTF-16 code units, matching TypeScript offsets. Evidence identifies the extraction method and category. Source snippets are excluded.

## Parsing and resolution

Use the pinned TypeScript Compiler API with one in-memory source file at a time. A file with parser diagnostics produces a warning and contributes no extracted relationships. A supported module reference can resolve locally, represent an external package, name a Node built-in, be unresolved, be unsupported, or be ambiguous.

Resolve through the retained inventory only. Prefer an exact candidate and conservatively check extension substitutions and directory index candidates. Multiple fallback matches are ambiguous. Missing supported relative references are unresolved only when the inventory is complete and mandatory exclusions cannot account for the miss. If Git ignore rules excluded any entries, a miss is unsupported because the profile does not retain ignored paths. Respect root `tsconfig.json` path aliases where a local mapping is supported. Package names can produce workspace package relationships without guessing export maps or external package entry points. Unknown bare references remain unsupported. No compiler host, network resolution, package-manager invocation, or configuration execution is used.

## Extraction boundaries

Record ES imports, re-exports, literal dynamic imports, supported CommonJS patterns, exported names, and selected declarations. Retain type-only information for dependencies. Computed imports remain unsupported. Recognize Express bindings through default imports, named Router imports, and straightforward CommonJS bindings. Registrations and mounts are limited to recognized receivers and safe literal paths. A same-named binding elsewhere in a file can suppress an indicator to avoid shadowing false positives. Client indicators cover unshadowed fetch and imported Axios with safe literal endpoints. URLs with credentials, query strings, or fragments are excluded. Configuration indicators cover supported listen calls, environment reference names, and literal Axios base URL origins. They do not establish runtime requests, environment values, port conflicts, or complete effective routes.

## Limits and cancellation

Process at most 2,000 source files, 512 KiB per source file, and 100,000 AST nodes per file, with a total traversal budget of 1,000,000 nodes and a 50,000-record evidence limit. Skip oversize or unreadable inputs with sanitized warnings. Check cancellation before reads and during traversal; synchronous parser calls cannot be interrupted. Preserve partial or cancelled status. Sort the accepted source inventory by code-unit order, visit nodes in source order, and emit deterministic results after excluding timing.
