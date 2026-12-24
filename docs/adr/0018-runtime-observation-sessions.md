# ADR 0018. Runtime observation sessions

**Accepted by owner, 2026-12-23.** The package boundary, explicit consent, mapping, snapshot isolation, limits and retention policy are approved. Implementation details below the boundary remain reviewable.

Static evidence cannot prove a call occurred. Use opt-in, expiring sessions tied to one authorized static snapshot and import bounded structured events. Store observation identities and aggregates separately. Compare through an overlay with explicit coverage and correlation uncertainty. Missing events never disprove static relationships.

Active instrumentation would require process privileges and execution consent. Permanent merging would lose time and provenance. Import-only sessions instead require operators to collect permitted traces and explicitly bind service identities. The first implementation uses a bounded session document in a separate SQLite table with cascading deletion. [Design](../architecture/runtime-intelligence.md) · [Contract](../specifications/runtime-intelligence.md)
