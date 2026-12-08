# Incremental source analysis walkthrough

```mermaid
sequenceDiagram
  participant Core
  participant Reader as Bounded reader
  participant Cache as Extraction cache
  participant Engine as Static analysis
  Core->>Reader: Read current eligible file
  Reader-->>Core: Checked, decoded source text
  Core->>Cache: Lookup repository, path, and SHA-256
  alt Compatible hit
    Cache-->>Engine: Unresolved source observations
  else Miss
    Engine->>Engine: Parse and extract source observations
    Engine->>Cache: Store a bounded copy
  end
  Engine->>Engine: Resolve imports against current inventory
  Core->>Core: Rebuild graph and diagnostic findings
```

A caller enables reuse by keeping an `ExtractionCache` and passing it to `scanRepository(root, { extractionCache })` on successive scans. Call `scanRepository(root)` for the default full scan. Cache entries are keyed by root and relative path. The entry carries a hash of the decoded parser input, the TypeScript version, and an explicit extraction semantics revision. The cache keeps at most 2,000 entries and 16 MiB of estimated serialized data by default. A byte or entry eviction is a normal miss.

Start in [readRepositoryText](../../packages/core/src/safe-reader.ts), where the opened file is checked again after reading. Then inspect [analyzeSources](../../packages/static-analysis/src/index.ts), which checks cache identity and applies the same node and evidence budgets on hits and misses. [The cache](../../packages/static-analysis/src/extraction-cache.ts) copies observations when storing and retrieving them so changes to one caller's report cannot mutate cache state. The report's `staticAnalysis.incremental` records newly parsed and reused files, misses by reason, retained cache paths that left the inventory, and stage timings. Paths that leave the inventory may have been deleted, renamed, or ignored.

For example, a scan may observe that `entry.ts` imports `./new.js` before the target exists. When you add `new.ts`, that source observation can come from cache. Resolution runs again and discovers the new target. [The differential tests](../../packages/core/test/incremental.test.ts) verify this and compare full and incremental modules, graph, findings, evidence, and warnings after edits and configuration changes.

Reading and hashing still do work proportional to total input bytes. The cache saves AST construction and extraction for unchanged content. Resolution, graph construction, and diagnostics continue to see current inputs. Run `node tools/benchmark-incremental.mjs 100 3` after building to measure three passes of the synthetic scenarios. Cache reuse alone does not guarantee lower elapsed time.

In production, [each worker](../../packages/jobs/src/worker.ts) owns a cache for one repository registration. The scheduler prefers an idle slot with matching ownership. A full dashboard scan refreshes that cache. An incremental scan verifies each input before reusing it, and a cold or reassigned slot parses normally. Worker restarts lose the cache while SQLite retains history.

Amdahl's Law explains why even eliminating all parsing cannot eliminate the time spent opening and checking files, resolving modules, rebuilding the graph, and writing a snapshot. Use the `--worker` benchmark option to measure the production queue, worker and storage together. [Monitoring and comparison walkthrough](monitoring-and-comparison-walkthrough.md)
