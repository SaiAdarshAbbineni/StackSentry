# Developer workflow architecture

[Accepted ADR 0021](../adr/0021-developer-workflows.md) · [CLI contract](../specifications/cli-contract.md)

```mermaid
flowchart TD
  Git[Authorized local Git objects] --> Temp[Bounded base and head directories]
  Temp --> Scan[Core static scans]
  Files[Authorized working tree] --> Scan
  Scan --> Compare[Core observations and review]
  Compare --> CLI[Commander and report renderers]
  CLI --> Gate[Offline policy exit code]
  CLI --> Preview[Local JSON, Markdown or SARIF]
  Files --> Worker[Local scan worker]
  Worker --> Store[Validated SQLite snapshot]
  Store --> Compare
  Compare --> API[Latest scan review endpoint]
  API --> Editor[VS Code Problems and impact]
  Editor --> Consent[Separate investigation consent]
  Consent --> Tools[Existing bounded local investigation]
```

## What changes mean

Two scans share one repository identity and analyzer version. Resolve HEAD to a concrete object once. Read only local objects and compare explicit trees. Blob materialization avoids Git clean/smudge filters and archive substitutions. An incoming command never takes a second arbitrary repository as its baseline. No historical row is rewritten. Scanning the worktree is separate from committed review.

The core indexes facts by hashed structural keys and diagnostics by rule, version and participating entities, including policy identity for scoped rules. A proof digest distinguishes movement and other evidence changes. Key stability depends on upstream entity identity. Changes in identity can produce a remove/add pair. Missing evidence or insufficient coverage limits conclusions. A removed endpoint is a potential breaking change.

Build forward and reverse maps in linear time in the detailed graph size. Breadth-first traversal records one shortest observed reverse path per reached file. The first step is a direct consumer. Cycles terminate through visited sets. Module evidence links related API, model, service and policy observations. These are impact candidates. Directory conventions infer application and package ownership. No execution or service availability is inferred.

## Editor

The extension runs as a local CommonJS VS Code adapter outside the pnpm build. It has no external runtime dependencies. One selected trusted file workspace is active at a time. Requests use the existing loopback bearer API. A worker performs the scan. The service rebuilds a bounded review from stored evidence and refuses a scan superseded by another job. The client checks canonical paths, directory identity and file timestamps before linking evidence. Saving invalidates the current view. Only local or mock investigation can start here. Hosted disclosure stays in the dashboard.

See the [threat model](../security/local-platform-threat-model.md) for trust assumptions.
