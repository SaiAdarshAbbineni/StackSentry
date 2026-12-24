# ADR 0007. Local SQLite storage

**Accepted by owner on 2026-12-24, within the documented scope.**

Use the built-in Node 22 SQLite adapter and preserve the existing Node engine constraint. Its experimental status is a compatibility risk, contained within the storage package. A native addon would add packaging work and an ORM would duplicate the migration schema.

Use normalized repository, scan, and attempt rows with one versioned snapshot per scan. Keep graph relationships and evidence in bounded JSON rather than duplicating them in graph-specific SQL tables. This keeps writes atomic and avoids redundant storage. Graph queries will reconstruct existing indexes and require bounded retrieval at the API.

Default retention is manual. Optional configured retention applies to terminal scans only. The local database is separate from target repositories and must be treated as sensitive application data.
