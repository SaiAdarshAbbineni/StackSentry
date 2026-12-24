# ADR 0010. Snapshot-scoped architecture investigations

**Accepted by owner on 2026-12-24, within the documented scope.**

Use an optional investigation package downstream of core, with lexical retrieval and bounded graph queries against one stored snapshot. Use opaque model-facing citation handles and resolve them locally. Keep requests and provider responses transient. The model remains an interpreter of evidence, and deterministic scans continue to run without it.

Structured retrieval uses graph relationships already computed during a scan. Embeddings would add compute, storage, and disclosure considerations without addressing citation validity. Direct model access to repositories would cross the reader and authorization boundary. The selected design trades some semantic recall for inspectable scope and retrieval.
