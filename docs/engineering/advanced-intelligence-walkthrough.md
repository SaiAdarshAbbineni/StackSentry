# Inspect an advanced scan

Build with the pinned package manager and run the synthetic checks from the repository root.

```powershell
pnpm install --frozen-lockfile
pnpm build
node tools/verify-advanced.mjs
node tools/verify-deployment.mjs
$env:STACKSENTRY_BROWSER_CHANNEL = "chrome"
node tools/verify-remediation.mjs --browser
node tools/benchmark-advanced.mjs
```

The first verifier writes a temporary inventory, scans it and compares the output with hand-written expectations. It then edits, renames and deletes synthetic files and compares cached scans against full scans. It never executes these files. For optional live evaluation, use the existing local llama.cpp server at 127.0.0.1 port 19431 with alias llama-local and add `--live` to the first verifier.

For an authorized repository, follow the [local demo](../demo-guide.md), make a fresh full scan and open Architecture → Advanced architecture. Choose the observation type and filter by module or target. Pages contain up to 25 records.

1. Review module resolution. An alias may mean different things in two project directories. A package boundary and an exported implementation are separate pieces of evidence.
2. Filter symbols by the defining module. Follow the imported binding through a barrel to the declared export. A potential call describes a syntax site. It does not establish execution.
3. Compare API endpoints and HTTP clients. A router mounted at /api and then /v1 with a GET handler on /users/:id accepts the path /api/v1/users/42 under the supported rules. A POST call can raise a method advisory. Inspect adapter coverage before interpreting missing routes.
4. Check database operations and configuration names. A model relationship describes a declared reference. Credentials and query contents are unnecessary for this review.
5. Check metrics. Many incoming dependencies suggest a change deserves additional review. The impact count estimates the number of modules reachable in reverse. Use the existing detailed graph for paths. Bounded means the traversal stopped before a complete count.
6. Review policy decisions alongside source evidence. To exercise a rule in your own fixture, use an opt-in policy like the following.

```json
{
  "enabled": true,
  "governance": {
    "version": 1,
    "rules": [
      {
        "kind": "forbid-layer",
        "scope": "ui",
        "target": "data",
        "severity": "warning",
        "rationale": "Route UI dependencies through services"
      }
    ]
  }
}
```

A direct import from ui into data triggers review. Suppression can hide the policy finding while retaining the real dependency. Only the existing [isolated correction workflow](remediation-walkthrough.md) can change temporary copies. See the [supported patterns](../specifications/advanced-intelligence.md) for limits.
