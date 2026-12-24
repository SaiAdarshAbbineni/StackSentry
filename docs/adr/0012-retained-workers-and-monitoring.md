# ADR 0012. Retained workers and reconciled monitoring

**Accepted by owner on 2026-12-24, within the documented scope.**

Retain an idle worker per scheduler slot and prefer a slot that last analyzed the same registration. A slot owns an extraction cache for one registration ID and canonical root. Reassignment clears the cache. Termination, process restart and removal drop it. A full scan parses every file and refreshes the cache. Incremental scans always reread and hash eligible source.

A coordinator-side cache would transfer extracted metadata between threads. SQLite persistence would add retention and corruption handling for sensitive source observations. Private worker memory avoids both. This choice can miss reuse when a slot serves another repository. It also retains the TypeScript runtime in idle workers.

Use nonrecursive native directory watchers over verified directories returned by discovery and its Git ignore policy. Bound registrations and directory handles. Coalesce events into scheduler work and reconcile periodically, on missing names and on overflow. Recursive native watching has platform-dependent semantics and delegates directory selection to the runtime. A watcher package would add a dependency without eliminating event loss. [Node.js filesystem watcher caveats](https://nodejs.org/docs/latest-v22.x/api/fs.html#fswatchfilename-options-listener)
