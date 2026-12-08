# Incremental source analysis

## Proposed design

Re-read the eligible source through the existing bounded reader and hash exactly the decoded input supplied to the parser. Metadata can help diagnose concurrent modification. Content is the cache criterion because an editor can preserve file size and modification time. Identity is the verified repository root plus normalized repository-relative path. Moving a source file changes evidence and module resolution context even when its contents are identical.

Reuse only successful, unresolved per-file observations. The cache identity includes the extraction schema and semantics revision, the TypeScript parser version, and the SHA-256 fingerprint. The path determines script kind. The initial parser has fixed options. A change to either parser options or extraction semantics requires a cache version change.

```mermaid
flowchart LR
  Scan --> Inventory[Discover and profile current inventory]
  Inventory --> Read[Bounded source read and fingerprint]
  Read --> Lookup{Compatible observations?}
  Lookup -->|Yes| Resolve[Resolve against current configuration and inventory]
  Lookup -->|No| Extract[Parse and extract]
  Extract --> Resolve
  Resolve --> Graph[Rebuild graph and diagnostics]
```

Fresh discovery handles new files, removed files, ignore settings and inaccessible entries. Fresh resolution handles changed package manifests, TypeScript configuration, workspace declarations and new targets for previously unresolved imports. Graph and diagnostic regeneration retain the deterministic full-scan rules. Incremental graph mutation and selective diagnostic invalidation would require additional dependency indexes and correctness proofs.

The production scheduler retains one private cache per idle worker slot and prefers the slot already assigned to a repository. SQLite records the requested mode. A full job refreshes observations without consulting previous entries. An incremental job can reuse compatible observations from that repository. An empty, incompatible, or evicted entry triggers normal extraction. Source buffers, ASTs and failed reads are absent from the cache. Extracted identifiers and route observations can be sensitive and remain in worker memory.

The cache is an optimization across scans of stable contents. A scan is not an atomic filesystem snapshot. The reader narrows races using opened-file checks. Differential tests compare matching completed full and incremental scans without timing or cache statistics.
