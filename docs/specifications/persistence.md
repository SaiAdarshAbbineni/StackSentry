# Local persistence

## Adapter

Use a thin typed adapter around `node:sqlite` on the existing Node range `>=22.16.0 <23`. DatabaseSync provides parameter binding and transactions on that runtime and ships with Node on Windows and Linux. The interface was experimental in Node 22.16.0 and emits a runtime warning. Keep its use within storage. The better-sqlite3 alternative provides an established synchronous API but adds native prebuild and rebuild requirements. An ORM would add another schema layer. Linux execution requires verification on a Linux host.

## Data model

| Record           | Key and constraints                               | Purpose                                                                 |
| ---------------- | ------------------------------------------------- | ----------------------------------------------------------------------- |
| Repository       | UUID, unique canonical path key                   | Registered root and creation time                                       |
| Scan job         | Integer FIFO sequence, unique UUID, repository FK | Durable status, scan options and timing                                 |
| Attempt          | Job FK and attempt number                         | Records the execution start and terminal status                         |
| Snapshot         | Job FK as primary key, schema version             | Owned metadata, graph nodes and edges, findings, and canonical evidence |
| Schema migration | Consecutive integer version                       | Tracks migrations applied transactionally                               |

The first snapshot format stores one bounded JSON payload per scan. The payload includes graph nodes and edges plus evidence IDs. Findings refer to the same evidence catalogue. SQLite writes the snapshot and updates the job and attempt in one transaction. A repository/sequence index supports history and a status/sequence index supports FIFO. Cascading deletes remove owned job metadata, attempts, and snapshots. Source trees remain outside application storage.

## Files, limits, recovery

Default application storage uses LocalAppData on Windows, Application Support on macOS, and XDG data home on Linux. An explicit path can override it. Reject a registration overlapping the database file and avoid following links at the configured database filename. New files use restrictive permissions where supported. Windows inherits the profile directory ACL. Application storage is local and unencrypted. Future report producers must project their payloads before persistence and exclude raw source, credentials, and literal endpoint values that could contain secrets.

Enable foreign keys and apply migrations in order inside transactions. Reject unsupported newer schemas. Leave failed migrations unapplied. Use a busy timeout, rollback on failure, and support explicit closure and reopen. Recovery marks running records interrupted while preserving queued records for a later scheduler.

Default caps are 500 jobs, 32 MiB per snapshot, and 256 MiB of database pages. A configured retention policy may keep only the most recent N terminal scans per repository. Without that policy, capacity errors require explicit deletion. Snapshot limits include UTF-8 bytes. SQLite rollback journals and the filesystem can require additional space; the database page budget is not a disk quota.
