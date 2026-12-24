# Remediation v1

Use explicit read and preview permissions. Require a completed static scan, one supported Compose TCP mismatch with a single bound listener, approved source scope and unchanged fingerprints. Replace only the numeric destination in the cited short mapping. Preserve host, indentation, quoting and line endings. Do not accept supplied diffs. Validate by regenerating all proposal fields and comparing against stored identities. Reject multiple edits, ambiguous declarations, stale or missing evidence and historical snapshots without fingerprints.

Treat origin, hostname, unresolved import and HTTP method advisories as guidance only. The current evidence cannot establish a unique intended deployment environment, alias, export or API contract. Do not generate patches for cycles or secrets.

Approval covers only this isolated patch. The source stays untouched. Verification compares before and after static findings, coverage and target alignment. Cancellation or rollback cannot overwrite developer changes. No target command endpoint.

## Authenticated HTTP contract

Under `/api/v1/scans/:scan/remediation`, GET lists transactions and GET `eligibility?findingId=…` checks stored metadata. POST with only `findingId` creates a 15-minute plan. GET `:id` returns metadata. GET subresources `history`, `verification` and `rollback` return recorded results. POST to the following transaction subresources.

| Action              | Required body fields                   |
| ------------------- | -------------------------------------- |
| preview or validate | read and generate both true            |
| approve             | read true, digest and scope isolated   |
| apply               | approval fields plus verifyStatic true |
| reject or cancel    | empty object                           |
| rollback            | digest                                 |

Return the diff on a validated preview only. Reject unexpected fields. Reopen a prior approval by reviewing the same diff again. Limit each scan to 100 transactions, each record to 128 KiB and the unified diff to 2 KiB. Only support root compose.yaml or compose.yml with one inline quoted host-to-container port mapping, optional loopback prefix and optional TCP suffix. Require a newline after the line, no inline comment, and at most 512 characters on that line. Read 3–8 eligible root inputs including policy and bound JS or TS, each single-link UTF-8 up to 64 KiB. A historical or incremental scan without complete identities requires a new full scan.
