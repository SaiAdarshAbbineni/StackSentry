# ADR 0019. Exact single-file remediation

**Accepted by owner for isolated writes and static verification only.**

Permit authenticated operators to authorize bounded reads of a specific finding's source set and separately request a local diff. Capture SHA-256 and file identity during scanning. Regenerate the exact single-line Compose correction and compare digests before approval and execution. No model-supplied paths or edits. Record only metadata, revision, results and audit history in SQLite. Bind single-use approval to repository, scan, source set, strategy, resulting bytes, displayed diff, expiry and isolated scope.

Use an exclusive private temporary directory outside the source for the minimum explicitly reviewed files. Re-read verified bytes only. Never enumerate and copy the entire tree. A Git worktree shares Git state and may invoke filters, expose tracked secrets or omit dirty files. Neither approach is a sandbox. Restrict verification to StackSentry static rescans of the approved subset. No Git invocation, target commands, hooks, dependency installation, original edits, commits or pushes.

Serialize operations with durable state transitions and a repository lease. On failure remove only unchanged transaction-owned files. Preserve unexpected changes, report recovery instructions and block conflicting work. Never infer success after interruption. Static consistency cannot establish runtime repair. The host and private workspace parent must be trusted against concurrent local tampering.
