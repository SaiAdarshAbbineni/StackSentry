# ADR 0022. Dashboard review and evidence handoff

**Accepted by owner on 2026-12-24, within the documented scope.**

Keep read-only projections in the authenticated loopback service. Present bounded system findings with the selected snapshot. A separate consented read may show validated policy declarations for the latest scan only when its configuration identity and digest still match. Retain the policy fingerprint even in scans without a remediation candidate. Older snapshots may require rescanning.

Enable Git review only at operator startup and on explicit confirmation for a registered repository. Use a fixed worker entry in the compiled CLI to run ADR 0021 against local commits. This keeps Git out of core and the request thread. It requires a matching sibling CLI build, two scans and cooperative cancellation. A shared adapter package could remove the build-layout dependency if packaging warrants it.

Use the rule and relative location as a manual handoff to the editor. The editor checks its own current authorized review. Avoid a custom URI handler that could turn arbitrary web links into file-open commands. Keep theme preference local and view links free of credentials and source coordinates. Use disposable demo data only after an explicit action.

Review the worker boundary, retention of configuration fingerprints and local metadata disclosure before release. This decision conveys no source-write or external-sharing authority.
