# ADR 0023. Private release candidates

**Accepted scope by owner, 2026-12-24.** Windows x64 and Ubuntu x64, Node 22.23.5, unsigned private archives, SHA-256 checksums and local validation. The owner selected MIT for original project code. No public release or signing is authorized.

The build collects compiled CLI and service modules, workers, dashboard assets and runtime dependencies into a fixed-order ZIP. Node is an operator prerequisite. This avoids embedding a runtime or running a package manager at startup. A separate archive per platform allows each installed dependency tree to be tested where it runs.

The manifest records file hashes, dependency information and migration compatibility. Checksums detect changes when compared to a trusted reference. They do not authenticate the publisher. Keep the previous installation and a matching offline backup to restore after migration. CI tests temporary candidates without publishing them.

Detailed distribution format, broader operating systems, update channels, signing, performance budgets and support commitments remain subject to review.
