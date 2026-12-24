# M14 acceptance preparation · 24 December 2026

The incoming tree was based on 2ff5fee with 61 changed tracked files (3,040 additions and 348 deletions) and 56 untracked files. These are cumulative working files. A separate local copy of tracked and non-ignored untracked files was tested before M15 changes. Preserve the untracked modules alongside their callers when staging. This checkpoint creates no commit.

## Review order

1. Compare [inference](agent-investigation-demo.md) and [runtime](runtime-intelligence-execution.md) against provider consent, bounded inputs, storage migration, revocation and retention tests. Review runtime and investigation changes together with the workspace lockfile.
2. Review [isolated remediation](remediation-execution.md) for fingerprint checks, transaction ownership, stale previews and rollback. Inspect the [advanced extraction](checkpoint-m13.md) and policy limits before interpreting graph differences.
3. Review the [developer integration record](developer-integration-execution.md) with the versioned report schema, Git adapter, inactive workflow example, server review route, private editor sources, packaging and verification tools. Check paths for sensitive names before sharing reports.

Windows baseline passed frozen installation, compilation, type checking, lint, formatting, browser tests, all 186 tests in 26 files and coverage (64.01% statements, 59.40% branches, 51.28% functions, 66.10% lines). Compiled intelligence, platform, API, deployment, system, offline AI, evaluation tests, advanced, runtime benchmark, isolated remediation browser and developer checks passed. The M14 record documents earlier WSL evidence separately.

[ADR 0021](../adr/0021-developer-workflows.md) is accepted. Two scans avoid checkout filters but cost time and exclude unsupported Git layouts. The editor relies on an operator-managed service. Acceptance still needs owner review of the report interface and retention, private editor usability and trust verification, policy provenance and export redaction review, and successful hosted Windows and Ubuntu jobs for the exact candidate. The last reported hosted revision is 2ff5fee. Any staging, commit, push, external disclosure, upload or release requires separate authority.
