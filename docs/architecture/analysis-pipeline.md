# Analysis pipeline

```mermaid
flowchart LR
    CLI["CLI scan, graph, diagnose"] --> Core["Core scanRepository"]
    Core --> Discovery["Discovery inventory"]
    Discovery --> Profile["Core repository profile"]
    Profile --> Static["Static analysis"]
    Static --> Graph["Architecture graph"]
    Profile --> Graph
    Graph --> Diagnostics["Diagnostics rules"]
    Static --> Diagnostics
    Diagnostics --> Report["ScanReport schema 1"]
    Core --> Report
```

```mermaid
flowchart TD
    CLI["@stacksentry/cli"] --> Core["@stacksentry/core"]
    Core --> Discovery["@stacksentry/discovery"]
    Core --> Static["@stacksentry/static-analysis"]
    Core --> Graph["@stacksentry/graph"]
    Core --> Diagnostics["@stacksentry/diagnostics"]
    Diagnostics --> Graph
    Diagnostics --> Static
    Graph -. type contracts .-> Static
    Static --> TS["TypeScript 5.9.3 runtime"]
```

[Core orchestration](../../packages/core/src/scan.ts) performs discovery once through profiling and supplies its inventory to static analysis. Core owns the bounded content reader. Static analysis does not have a compiler host and can only consume bytes supplied through that boundary. The graph links extracted source and package evidence. Diagnostics reuses graph queries and looks up normalized evidence rather than reopening files.

The report retains stage status, warnings and the data produced so far. A failed or cancelled stage prevents dependent stages from running. Partial stages pass through the retained data and allow positive observations where supported. Progress events contain stage names, status and elapsed time. They do not include file contents. The CLI formats the report for human use or JSON, with status messages on stderr.

See the [static analysis](../specifications/static-analysis.md), [graph](../specifications/architecture-graph.md), and [diagnostic](../specifications/diagnostic-engine.md) specifications for limits and supported interpretations.
