# First StackSentry review

Use the pinned toolchain on a trusted checkout. From the project root run

```sh
pnpm install --frozen-lockfile
pnpm build
node tools/start-demo.mjs
```

1. Visit http://127.0.0.1:4318 and open the indicated token file privately. Paste the token and select Connect. Avoid screen sharing the file or pasting it in chat.
2. Select **Register and scan demo**. The service authorizes only a disposable copy of system-demo. The example deliberately changes one container target. No model is required.
3. In **Overview**, compare the Compose target 8000 with listener 8080. Open **View evidence**. This is a static warning. Check the referenced configuration and source. No request failure has been observed.
4. In **Architecture**, select a component. Switch to Detailed graph, search a node and focus its neighborhood. Follow the alternate lists for keyboard navigation. Review APIs and data and check truncation before inferring absence.
5. Compare snapshots after another scan. Check Scan history before deleting data. Ctrl+C ends the demo and removes its temporary data on orderly shutdown. If interrupted forcibly, treat leftover data as private.

## Other workflows

The disposable demo intentionally omits Git history and a model. Stop it before starting the regular [local platform](../../README.md). Choose explicit allowed roots and a private database outside those roots. The [investigation guide](agent-investigation-demo.md) covers provider setup, disclosure and offline fixtures. Inspect citations before accepting any interpretation. [Runtime](runtime-intelligence-walkthrough.md) requires separate session and import permission. [Remediation](remediation-walkthrough.md) verifies a temporary copy only.

For a trusted Git store, set `$env:STACKSENTRY_ENABLE_GIT='1'` in the service PowerShell session before `pnpm start`. Register the allowed repository. In Architecture changes enter two full lowercase SHA-1 commit IDs or HEAD. Authorize the comparison. Check coverage and potential paths, select a report format and save locally. Inspect filenames before sharing. Remove the variable and restart to disable Git. Policies requires an explicit read and matching latest scan.

For the CLI and private editor see the [developer walkthrough](developer-integration-walkthrough.md). Select the correct local folder, save documents, run StackSentry: Scan and compare the dashboard rule and location with StackSentry: Evidence. A newer scan or changed file requires rescanning. Use Disconnect to clear a stale token. Never trust an unfamiliar workspace solely to enable a command.
