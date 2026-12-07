# Intelligence engine walkthrough

## From files to syntax trees

Start with [scanRepository](../../packages/core/src/scan.ts). It profiles the target once, then [analyzeRepositoryProfile](../../packages/core/src/static-analysis.ts) supplies file names and the bounded [reader](../../packages/core/src/safe-reader.ts). The reader permits a regular file at a supported, checked repository-relative path and limits how many bytes it reads. The parser receives text, never a target module to import.

An abstract syntax tree (AST) represents syntax as parent and child nodes. In `import { value } from "./value.js"`, a TypeScript import node has an import clause and a string-literal module specifier. The [parser loop](../../packages/static-analysis/src/index.ts) creates one source tree at a time and visits its nodes using a stack. It keeps extracted records and releases the source tree before moving on.

[Extraction](../../packages/static-analysis/src/extract.ts) recognizes an import declaration by node kind, records its bindings, and sends the literal specifier to [resolution](../../packages/static-analysis/src/resolution.ts). Exports use their own syntax nodes, including supporting evidence for re-exports. Resolution checks the retained inventory: `./value.js` can resolve to `value.ts` when the explicit JS file is absent and exactly one supported source substitute exists. An ambiguous or unsupported reference keeps that status. No target code, package resolution hooks, or configuration modules run.

Evidence records the repository-relative file and a source range with 1-based line and UTF-16 column numbers. For example, an observed import contributes a location even when its target is unresolved. Express and HTTP indicators depend on limited lexical provenance. They reveal what expressions were written and cannot establish which code paths run.

## From syntax trees to a directed graph

The [builder](../../packages/graph/src/index.ts) uses a node for a module and a directed edge from an importing module to its resolved target. Node and edge IDs encode logical identity, so the same input produces stable IDs. An edge can hold metadata such as whether the import is type-only, whether the relationship is inferred, and which evidence IDs support it.

[ArchitectureGraph](../../packages/graph/src/graph.ts) groups edges in adjacency lists indexed by both endpoints. If A imports B and B imports C, a queue-based breadth-first search from A discovers C at distance 2 and reconstructs the shortest path from predecessor links. A stack-based depth-first search follows a branch before visiting others. Starting at C and following incoming edges identifies A and B as potentially affected by changes to C.

If C also imports A, all three modules form a strongly connected component: each can reach every other. The iterative implementation records finishing order in the forward graph, then collects components in the reversed graph. This uses linear time and space in the selected graph and avoids recursive calls on long chains. Type-only edges can be filtered to check whether a cycle is still observed without them.

## From relationships to findings

[Diagnostic rules](../../packages/diagnostics/src/rules.ts) consume the graph and static evidence. For example, unresolved imports are findings only when supported relative resolution clearly misses and analysis is complete. HTTP mismatches stay advisory and require a recognized loopback server binding. [The runner](../../packages/diagnostics/src/index.ts) verifies that finding references exist, deduplicates stable IDs, orders the output, and records an isolated warning if a rule fails. Severity and certainty describe different things: a consequential failure can still be only weakly supported.

Cancellation propagates through the profile, reader, analysis, graph, and rules. Stages record partial, cancelled, failed, or skipped status when appropriate. The synchronous parser call cannot stop midway, so the orchestrator checks at safe boundaries. Filesystem errors and unsupported syntax produce structured warnings without copying raw source or OS messages.

Use [the full-stack fixture generator data](../../tools/intelligence-fixtures.json) and the [pipeline test](../../packages/core/test/scan.test.ts) to follow a real example. The frontend calls a literal endpoint and imports a shared workspace package. The backend mounts an observed Express router. The profile, analysis and graph preserve the evidence used by the diagnostics without starting either application.
