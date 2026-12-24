# Reproduce the synthetic investigation

The demo never starts the analyzed application. All traffic records are invented inputs, including the HTTP 503. Use a separate test session for real sanitized data.

1. Install the pinned workspace with `pnpm install --frozen-lockfile` and run `pnpm build`. For a browser-only run use `node tools/verify-demo-browser.mjs --ai`. That mode tests runtime import and static mock answers without invoking a runtime model.
2. For genuine local inference follow [the llama.cpp setup](agent-investigation-demo.md#local-gguf-inference). With the model already listening, run `node tools/verify-demo-browser.mjs --runtime-live` in the configured shell. This adds a third static service in a temporary fixture and tests the runtime model response. Use `--live-llama` instead to include all 13 static cases. Set STACKSENTRY_DEMO_SCREENSHOTS to a local output directory for screenshots.
3. For manual inspection, scan a copy of `tools/fixtures/system-demo` with the Compose mapping changed from 5000:8080 to 5000:8000. The static listener remains 8080. A host client might miss the listener. No outage has been proved.
4. Generate both synthetic inputs together from the repository root. The session expires after an hour.

```powershell
node --input-type=module -e "import {runtimeScenario} from './tools/runtime-scenario.mjs'; console.log(JSON.stringify(runtimeScenario(),null,2))"
```

5. Open **Runtime** on the completed scan. Paste the session object under **Create an observation session**. Check that frontend maps to web, backend to api and worker is deliberately unmapped. Confirm the time range and approve creation. Paste just the batch object under **Import trace JSON**. Approve the import separately.
6. Select **Observed**. Of 21 frontend-to-backend requests, one has HTTP 503. The median is 45 ms and p95 is 450 ms. Inspect call0 to compare destination 8080 with declared TCP target 8000. The latency threshold is 200 ms. The backend-to-worker call is outside the explicit policy and has ambiguous identity. Its single sample cannot support a latency finding.
7. Inspect coverage. One dropped event, a gap and unknown sampling limit any conclusion. Ask **Which observed requests failed?** Use claim handles and event IDs to compare the explanation with the deterministic result. A discrepancy is not proof of causation.
8. Under **Revoke access**, choose **Delete session and evidence**. Reopen the static scan. Its findings and original source locations are independent of this import.

[Exact format and limits](../specifications/runtime-intelligence.md) · [Execution record](runtime-intelligence-execution.md)
