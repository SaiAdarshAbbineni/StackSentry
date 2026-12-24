# ADR 0021. Local developer workflows

**Accepted by owner during M14 acceptance preparation, 2026-12-24.**

Keep the Git process adapter in the CLI, the deterministic review projection in core and the local editor adapter in a standalone extension directory. Both the CLI and authenticated API use the same core rules. Commands preserve exit codes 0, 1 and 2. Give CI new versioned reports alongside the legacy local interface.

For authorized Git ranges, reconstruct regular files from local blobs in disposable directories. Use a separate Git metadata directory, validated SHA-1 commit IDs, no inherited repository configuration or checkout filters and no network transport. This costs two scans and limits the supported repository formats. Direct checkout or worktrees would expose shared Git state and filter execution. Reading existing storage alone would require proven revision provenance on historical snapshots, which is absent today.

Use the existing loopback service for VS Code. This avoids embedding analysis or distributing a Node runtime but requires an operator-managed service and an authenticated local token. Keep the VSIX private. Owner review is required for the report interface, retention and any remote integration. This decision conveys no publication, disclosure or remediation authority.
