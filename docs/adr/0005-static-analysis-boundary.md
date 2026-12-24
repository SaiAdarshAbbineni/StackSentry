# ADR 0005. Isolated TypeScript source analysis

**Accepted by owner on 2026-12-24, within the documented scope.**

Use TypeScript 5.9.3 as a runtime dependency of the static analysis engine. Parse one safe-read source buffer at a time without a compiler host. Resolve against the discovered inventory and narrowly supported local mappings. Core owns the reader callback and already has the repository profile needed to construct the input.

Using a type checker could give better semantic provenance, but would require a deliberately restricted virtual compiler host and more retained state. The syntax-only approach keeps reads and resolution explicit. It supports evidence locations and conservative lexical inference. It does not prove runtime behavior.
