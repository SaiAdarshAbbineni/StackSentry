# Remediation architecture

The scanner fingerprints eligible input. The server resolves an authorized finding against its immutable scan. Pure planning checks proof and builds a narrow unified diff. A separate transaction coordinator owns approval, isolated materialization and static verification. SQLite owns conditional transitions and history. The dashboard presents the server result. Model advice never grants authority.

```mermaid
flowchart LR
  Scan --> Evidence --> Planner --> Diff
  Diff --> Review --> Isolation --> Rescan --> Comparison
  Rescan --> Rollback
  Review --> Audit
  Isolation --> Audit
  Comparison --> Audit
```

[ADR 0019](../adr/0019-isolated-remediation.md) records alternatives and failure boundaries. A small isolated projection trades whole-project coverage for predictable file scope. Reject unsupported inputs instead of widening access.

## State and durability

PROPOSED advances through VALIDATED and AWAITING_APPROVAL to APPROVED. The operator can cancel before application. Expired or changed inputs become STALE. Applying consumes approval before exclusive directory creation. APPLYING records each read-back identity, APPLIED precedes VERIFYING, then VERIFIED retains the workspace until rollback. A failed comparison enters FAILED and attempts cleanup. An interrupted operation permits inspected rollback without replay. A missing directory requires no unlink. An unrecorded file requires manual review.

SQLite v4 updates the revision, compact metadata, history and active repository lease in one transaction per transition. An in-process guard excludes overlapping actions on one ID. A unique partial index excludes two active plans per repository. Active scans cannot be pruned. Filesystem writes cannot share SQLite atomicity. A crash between writing and recording a file can leave a private directory that the server refuses to clean automatically. No audit entry is a tamper-proof signature.

Verification checks completed coverage of the reviewed files, service identities and associations, target alignment, removal of the original finding and absence of new or unexpectedly lost diagnostics. A changed unrelated finding outside this subset can conservatively fail the comparison. It does not prove graph equivalence or operational repair.
