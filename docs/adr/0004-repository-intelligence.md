# ADR 0004. Repository intelligence and scoped text reads

**Accepted by owner on 2026-12-24, within the documented scope.**

## Proposal

Keep repository intelligence in core and pass a directory-filter callback into discovery. Discovery retains a metadata-only default. Core reads repository-local ignore policies through an explicitly bounded text reader, then classifies the retained inventory and reads eligible package manifests. The CLI presents the versioned profile.

Use `ignore` 7.0.17 to match Git patterns. Core rebases nested patterns to repository-relative scope and combines them with inherited rules. The walker applies mandatory exclusions before the optional filter and prunes excluded directories. The matcher runs with case-sensitive, normalized path semantics.

## Alternatives and consequences

A dedicated workspace could be useful when several engines consume the reader and classification independently. The current features form a single profiling pipeline in the existing core boundary. Handwritten glob matching would require reproducing Git's escaping, ordering, and directory behavior. The pinned library handles matching while StackSentry owns scope, limits, and failure handling.

The safe reader narrows check-to-use races through path and opened-file metadata checks. It cannot provide atomic containment across supported platforms. Profiles report declaration evidence and explicitly record incomplete analysis. See the [repository intelligence specification](../specifications/repository-intelligence.md).
