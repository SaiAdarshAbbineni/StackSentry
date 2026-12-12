# StackSentry live demo

Allow five minutes. The demo runs on loopback, uses a temporary copy of the bundled fixture, and works offline after dependencies and the workspace build are available. It does not start the target application, build containers, or call an AI provider.

## Prepare and start

From the StackSentry checkout in Windows PowerShell, create a fresh copy and introduce one deliberate inconsistency. The Compose host port stays at 5000 while the container target changes to 8000. The Express application listens on 8080.

```powershell
New-Item -ItemType Directory -Path tmp -Force | Out-Null
$demo = Join-Path $PWD ('tmp/system-demo-' + [guid]::NewGuid().ToString('N'))
Copy-Item -LiteralPath 'tools/fixtures/system-demo' -Destination $demo -Recurse
$compose = Join-Path $demo 'compose.yaml'
[IO.File]::WriteAllText($compose, [IO.File]::ReadAllText($compose).Replace('5000:8080', '5000:8000'))
$data = Join-Path $env:LOCALAPPDATA 'StackSentry-demo'
.\tools\start-local.ps1 -RepositoryRoot $demo -DataDirectory $data
```

After a successful build you can use `-UseExistingBuild` to skip installation and rebuilding. Open the private token file printed by the script and paste its contents into **Local session token**. Keep the token out of screen recordings.

On Linux, perform the same setup from the checkout. Skip the install and build lines on an already prepared offline machine.

```sh
mkdir -p tmp
demo=$(mktemp -d "$PWD/tmp/system-demo.XXXXXX")
cp -R tools/fixtures/system-demo/. "$demo/"
sed -i 's/5000:8080/5000:8000/' "$demo/compose.yaml"
data="${XDG_DATA_HOME:-$HOME/.local/share}/StackSentry-demo"
export STACKSENTRY_ALLOWED_ROOTS="$demo"
export STACKSENTRY_TOKEN_FILE="$data/api.token"
export STACKSENTRY_DATABASE="$data/history.sqlite"
export STACKSENTRY_PORT=4318
unset STACKSENTRY_AI_PROVIDER
test -f "$STACKSENTRY_TOKEN_FILE" || node tools/create-local-token.mjs "$STACKSENTRY_TOKEN_FILE"
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

## Present the workflow

1. Open `http://127.0.0.1:4318`, connect, and register the demo directory. Click **Start scan** and wait for completion.
2. Open **Architecture**. Drill into the Compose deployment, inspect service-to-module bindings and look for the declared browser communication from `web` to `api`. Describe it as declared intent.
3. Select `compose.yaml` under **Infrastructure observations**. Explain that the browser uses host port 5000, while a container target must agree with the app’s listener.
4. Open **Compose target port differs from the bound application listener** under **System findings**. Point out the Compose, policy, and TypeScript evidence.
5. Edit the copied `compose.yaml` in a second terminal or editor. Replace `5000:8000` with `5000:8080` and save. The fixture in `tools/fixtures` remains the reusable starting point.
6. Click **Incremental scan** and wait for completion. Open **Architecture changes**, choose the original broken scan under **Before snapshot** and the corrected incremental scan under **After snapshot**. Point out the removed system finding. StackSentry compares static snapshots, so the removal does not establish runtime service health.
7. If time permits, open **Repositories** and enable monitoring. Explain that monitoring queues incremental scans and that a degraded watcher calls for a manual scan. Stop monitoring before leaving the demo.

Keep AI disabled for the live demo. The automated browser checks use a labeled mock provider. To verify the architecture workflow without opening a browser, run `node tools/verify-deployment.mjs` after building.

The separate demo browser verifier runs the above flow with real local HTTP, a worker, and SQLite. After building, run `node tools/verify-demo-browser.mjs`. Set `STACKSENTRY_BROWSER_CHANNEL=chrome` to use installed Chrome and `STACKSENTRY_DEMO_SCREENSHOTS=docs/assets/screenshots` to refresh the five screenshots.
