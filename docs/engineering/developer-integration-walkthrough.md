# Review a change with StackSentry

## Start with a disposable example

Use Node 22.23.5, pnpm 12.26.0 and Git. Run from this trusted StackSentry checkout.

```powershell
pnpm install --frozen-lockfile
pnpm build
node tools/verify-developer.mjs --samples
Get-Content tmp/review.md
```

The verifier creates temporary Git objects only in a fresh synthetic repository. Its original web client calls GET /status. The changed web module imports API implementation code, the handler switches to POST and Compose gains a service dependency. A renamed file exercises both revision paths. The baseline must pass. The changed comparison must fail the warning threshold for the layer violation and API mismatch. The verifier succeeds only if the expected failures occur.

Open tmp/review.md and find the new import. Follow the reverse path from apps/api/main.ts through apps/web/main.tsx to apps/web/page.ts. A potential consequence is that the page loses its status data. Check the contract owner before deciding whether to restore the GET handler or change client behavior. Neither change is authorized automatically. Inspect the structured records in tmp/review.json and tmp/review.sarif. These are local previews. The offline investigation verifies citation handling with a fixture provider.

## Review your own authorized project

```powershell
$cli = 'apps/cli/dist/index.js'
$repo = 'C:\Dev\your-authorized-project'
node $cli doctor
node $cli status $repo
node $cli impact $repo --file apps/api/main.ts
$base = Read-Host 'Full base commit SHA'
node $cli diff $repo --base $base --head HEAD --format markdown
node $cli export $repo --base $base --format sarif
node $cli policy check $repo --base $base --strict --severity warning --format json
$LASTEXITCODE
```

The range uses committed blobs. Uncommitted changes are visible to status and working-tree impact. A shallow clone may lack the base. Obtain the missing revision separately. See the [CLI reference](../specifications/cli-contract.md) and [inactive workflow template](../examples/architecture-review.yml). For PR evaluation pass the base and head commit IDs, never a shell expression. Review the generated diff and any ambiguous coverage before sharing.

## Try the local extension

Start the [authenticated local platform](development-workflow.md#run-the-local-platform) on the default port with a narrow allowed root. After configuring the environment, `node apps/cli/dist/index.js serve` launches the built service. Keep the token private. Use the command palette in a trusted local workspace.

1. Launch a development window with `code --extensionDevelopmentPath="$PWD/apps/vscode-extension"` from StackSentry. Open only an authorized local project.
2. Run **StackSentry: Scan**. Select a folder if prompted, consent to scanning saved files and enter the bearer in the masked prompt. The service must already be running. Progress follows the queued scan. Cancellation requests server cancellation when possible.
3. Review Problems and use **StackSentry: Evidence** to jump to a checked location. Save and rescan if files have changed.
4. Open a saved source file and run **StackSentry: Impact**. Read the paths in Output. **StackSentry: Dashboard** opens the local dashboard.
5. Use **StackSentry: Investigate** with a configured local model or explicitly labeled fixture provider. Confirm the question. A hosted provider requires the existing dashboard disclosure process.
6. Run **StackSentry: Disconnect** to clear the saved editor credential and Problems.

## Local package and host tests

```powershell
python tools/package-extension.py
$profileDir = Join-Path $env:TEMP ("ss-vscode-" + [guid]::NewGuid())
code --user-data-dir "$profileDir" --extensions-dir "$profileDir/extensions" --disable-extensions --extensionDevelopmentPath="$PWD/apps/vscode-extension" --extensionTestsPath="$PWD/tools/verify-vscode.cjs"
```

Run the sample generator first. The package script uses Python's standard ZIP library and an explicit manifest and three-file code allowlist. The private unsigned VSIX is under apps/vscode-extension/dist. The test profile avoids using a developer's saved token. Do not run the Disconnect test against a personal profile.
