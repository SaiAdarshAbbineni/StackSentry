# Advanced architecture intelligence

[Accepted ADR 0020](../adr/0020-advanced-static-observations.md) · [Supported syntax](../specifications/advanced-intelligence.md)

```mermaid
flowchart TD
  I[Discovery inventory] --> R[Authorized reader]
  R --> C[Local configs and manifests]
  R --> T[TypeScript syntax observations]
  T --> K[Bounded observation cache]
  K --> M[Resolve imports and symbols]
  C --> M
  M --> G[Detailed dependency graph]
  T --> E[Express and Mongoose facts]
  E --> S[System projection v1]
  G --> S
  P[Declarative policy] --> S
  S --> H[SQLite scan snapshot]
  H --> A[Authorized paged explorer]
  H --> L[Bounded local investigation tools]
  L --> V[Developer review]
```

The syntax cache contains unresolved observations. Its compatibility revision changed. Every pass rebuilds config selection, imports, symbol edges, route contracts, database edges and governance results. No repository configuration is executed. The optional `system.advanced` section has its own schema version, row and byte limits. Older snapshots keep their original meaning. The snapshot validator checks row shape and the existing system reference constraints. No SQLite migration is needed.

The detailed graph keeps module edges and package identity, including both when a workspace export points to a file. The system graph adds exported symbols and model nodes. IMPORTS_SYMBOL and IMPORTS_TYPE are distinct. CALLS_SYMBOL and ACCESSES_MODEL represent potential use. REFERENCES_MODEL requires a unique candidate. An HTTP association requires a compatible static method, path and unambiguous listener or explicit deployment evidence. The dashboard requests bounded pages instead of downloading the graph.

## Cost and failure modes

- Nearest configuration lookup climbs directory ancestors. Paths patterns are capped at 128 with eight substitutions each. At most 256 additional configuration and package reads are attempted, each at most 64 KiB. Local inheritance stops at 12 levels. Unsupported inputs cannot invoke a compiler host.
- Symbol lookup uses an iterative stack with a visited set keyed by file, export and type mode. It follows explicit exports before stars and excludes default from star propagation. Each search stops after 2,048 visited states. The scan shares 150,000 work units for module and binding visits. Missing definitions and exhausted searches produce uncertainty.
- Router expansion uses a stack with ancestor checks and up to 16 levels. Each resolver has a 100,000 observation budget. Joined paths are bounded at 512 characters. Incomplete supported registration coverage suppresses absence comparisons.
- Module incoming and outgoing counts use distinct inventory destinations. Iterative strongly connected component traversal is linear in vertices and edges before sorting. Singleton SCC size is one. Degree ordering costs O(V log V). Depth is the furthest shortest outgoing distance. Potential impact counts distinct reverse-reachable modules excluding the starting node. Bounded breadth-first queries share 60,000 edge visits with at most 256 seen nodes per search. Missing numbers appear as bounded. These metrics include types and do not measure runtime traffic or quality.
- The projection stores up to 12,000 observations and approximately 3 MB of serialized rows. A row with a text field longer than 4,608 UTF-16 code units is omitted to match snapshot validation. Truncation marks the projection partial. Source limits remain independent. Separate API pages default to 25 rows and allow at most 50. Search filters local labels, paths and targets. System evidence retains scan-relative coordinates. Metrics use a module anchor at line one.
