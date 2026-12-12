# System intelligence walkthrough

1. Start in [scanRepository](../../packages/core/src/scan.ts). It builds the original detailed graph and then reads eligible infrastructure and policy files. Each scan starts from the current inventory, including incremental scans.
2. Follow [the infrastructure parser](../../packages/core/src/infrastructure.ts). A Compose mapping such as `"8080:3000"` declares a published host port of 8080 and a container target port of 3000. A Dockerfile's `EXPOSE 3000` records a container port declaration. Compose service names can resolve inside their network at runtime, which this static parser does not observe.
3. Inspect [deriveSystem](../../packages/core/src/system-model.ts). It retains original graph IDs, creates a parent link for each child, and folds source imports into package relationships while preserving evidence. A Compose service and a source module remain distinct unless a supported relation ties them together.
4. Read [system rules](../../packages/core/src/system-rules.ts). Two services publishing 8080 may be legitimate if the protocols differ or the declarations belong to separate contexts. A duplicate publishing rule needs an overlap in one supported standalone file. Static declarations can suggest a failure cause but cannot verify it. For an opt-in environment contract, the rule compares observed variable names in one module with the list the owner declared in [the bounded policy file](../../packages/core/src/system-policy.ts).
5. Open [SystemView](../../apps/dashboard/src/system-view.tsx). The default architecture tab shows system children. Drill into an entity to see its observations or open the detailed graph. Selecting a finding displays its state, relevant positions and investigation guidance from the [system API](../../apps/server/src/system-view.ts).
6. Trace [AI prompt construction](../../packages/investigation/src/investigate.ts). It can project system counts and known finding categories with opaque citations. Infrastructure names and raw configuration values stay outside that projection. Hosted use still requires approval of the exact payload.

To enable a package rule, create this root-local `stacksentry.config.json` in an authorized fixture:

```json
{
  "enabled": true,
  "forbiddenPackageDependencies": [
    { "from": "@example/ui", "to": "@example/internal" }
  ]
}
```

Use `pnpm cli diagnose <path> --fail-on-policy` to fail when at least one supported violation is recorded or an enabled policy cannot be validated. `pnpm cli scan <path> --redacted` emits only fixed status fields and aggregate counts. Use full reports only where repository paths and identifiers can be shared.

Run `node tools/verify-system.mjs` after building. Precision measures the share of detections labeled correct. Recall measures the share of labeled positives detected. The verifier records unsupported inputs separately from true negatives, then checks evidence references, SQLite persistence and historical compatibility.

## Follow a deployment finding

1. Open the [demonstration policy](../../tools/fixtures/system-demo/stacksentry.config.json). Its selected Compose file names the services and binds each to an exact module. The communication entry names the browser module, its expected HTTP method and path, and the intended recipient.
2. Compare the API's [Express listener](../../tools/fixtures/system-demo/apps/api/main.ts) and [Compose ports](../../tools/fixtures/system-demo/compose.yaml). The direct literal or uniquely named numeric constant is static listener evidence. The left side of the publishing expression is the browser-facing host port. The right side is the target container port.
3. Build StackSentry and run `node tools/verify-deployment.mjs`. It copies the fixture, introduces a mismatched target port, and compares the persisted scans before and after the edit. The context exposes static evidence and bounded impact. It then restores the mapping and verifies that an unsupported follow-up cannot claim a finding was resolved.
4. Read the [labeled cases](../../tools/deployment-evaluation.mjs). Classify ambiguous or unsupported scenarios before calculating precision or recall. A fixture for a dynamically mounted router tests abstention, whereas a supported wrong method must count as a false negative if missed.
