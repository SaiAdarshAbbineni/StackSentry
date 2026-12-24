# StackSentry

**Local-first architecture intelligence with evidence you can inspect.**

A dependency graph can tell you what imports what. It takes more context to explain why a Compose service forwards traffic to the wrong port, which app a client intends to reach, or what changed after a fix. StackSentry reads JavaScript, TypeScript, package manifests, and supported Docker configuration to help engineers answer those questions from one local workspace.

[Start the disposable local demo](docs/engineering/product-experience-walkthrough.md) · [Guided investigation](docs/demo-guide.md) · [Read the architecture](docs/architecture/system-intelligence.md) · [Interview guide](docs/interview-guide.md)

![Overview showing the Compose target and application listener from the synthetic demo](docs/assets/product/after/overview.png)

After a frozen install and build, run `node tools/start-demo.mjs`. Open the printed loopback address, paste the private token from its file and select **Register and scan demo**. Ctrl+C removes the temporary copy on orderly shutdown. No AI setup is required. See [local verification](docs/engineering/product-experience-execution.md) and [approved release scope](docs/engineering/v1-release-scope.md).

## Review changes locally

After building, run `node apps/cli/dist/index.js policy check . --strict --format json` in this authorized checkout. For a Git comparison, supply `--base` with a full commit ID. A failed policy gate returns 1. Use `export` for reports without the threshold gate. Legacy full scan JSON is for local use.

[CLI contract](docs/specifications/cli-contract.md) · [Git, CI and VS Code walkthrough](docs/engineering/developer-integration-walkthrough.md) · [M13 checkpoint](docs/engineering/checkpoint-m13.md)

## What you can do

- [Explore advanced architecture](docs/engineering/advanced-intelligence-walkthrough.md) on a fresh scan. Inspect module resolution, re-exported symbols, mounted Express endpoints, Mongoose declarations, policy decisions and bounded impact estimates. [Coverage and limits](docs/specifications/advanced-intelligence.md)

- Explore application and package boundaries, source modules, dependencies, routes, and declared infrastructure.
- Trace deterministic findings to source or configuration coordinates. Follow bounded dependency paths and inspect potential impact.
- Register repositories, run full or incremental scans, monitor local changes, and compare SQLite snapshots.
- Use the CLI for human-readable or versioned JSON output. Use the dashboard for drill-down and evidence inspection.
- Enable optional snapshot-scoped AI investigation with local Ollama, llama.cpp or a compatible hosted provider. Hosted requests require explicit configuration and approval of the exact disclosure. The placement demo also has a clearly labeled offline mock. [AI demo and provider setup](docs/engineering/agent-investigation-demo.md)

| Running product                                                 | What it shows                                                               |
| --------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [Scan overview](docs/assets/screenshots/overview.png)           | Parsed source, inventory, relationship counts and execution stages          |
| [Finding evidence](docs/assets/screenshots/evidence.png)        | Compose port advisory linked to configuration and Express listener evidence |
| [Continuous monitoring](docs/assets/screenshots/monitoring.png) | Watcher health, pause and resume controls, and access to latest history     |
| [Snapshot comparison](docs/assets/screenshots/comparison.png)   | The advisory removed after an incremental scan of the corrected fixture     |

## Quick start

Install Node.js 22.16.0 or later within the Node.js 22 line, Git, and pnpm 12.26.0. Clone the repository and enter the checkout.

```sh
git clone https://github.com/SaiAdarshAbbineni/StackSentry.git
cd StackSentry
```

On Windows PowerShell, authorize a single directory. This example scans the bundled fixture. The launcher installs from the lockfile, builds the workspace, and creates a private local token file if needed.

```powershell
.\tools\start-local.ps1 -RepositoryRoot (Join-Path $PWD 'tools/fixtures/system-demo')
```

On Linux or WSL, use the equivalent manual start.

```sh
export STACKSENTRY_ALLOWED_ROOTS="$PWD/tools/fixtures/system-demo"
export STACKSENTRY_TOKEN_FILE="${XDG_DATA_HOME:-$HOME/.local/share}/StackSentry/api.token"
pnpm install --frozen-lockfile
pnpm build
test -f "$STACKSENTRY_TOKEN_FILE" || node tools/create-local-token.mjs "$STACKSENTRY_TOKEN_FILE"
pnpm start
```

Open `http://127.0.0.1:4318` after the listener starts. Paste the token from the private file into **Local session token**, register the authorized directory and choose **Start scan**. Ctrl+C stops the service. To demonstrate a finding and resolve it, copy the fixture and follow the [demo guide](docs/demo-guide.md).

### CLI

Run these commands from the checkout. Replace the fixture path with a repository you are authorized to analyze.

```sh
pnpm cli scan ./tools/fixtures/system-demo
pnpm cli scan ./tools/fixtures/system-demo --redacted
pnpm cli graph ./tools/fixtures/system-demo --format json
pnpm cli diagnose ./tools/fixtures/system-demo
```

## Architecture

```mermaid
flowchart LR
    CLI[CLI] --> Core[Scan orchestration]
    UI[React dashboard] --> API[Fastify loopback API]
    API --> Jobs[Bounded scan scheduler]
    Jobs --> Workers[Node.js workers]
    Workers --> Core
    Core --> Inventory[Repository discovery]
    Inventory --> AST[TypeScript AST and Compose parsing]
    AST --> Model[Detailed graph and system projection]
    Model --> Rules[Evidence-backed rules]
    Workers --> Store[SQLite snapshots]
    Store --> API
```

**Stack** TypeScript, Node.js, pnpm, React, Vite, Fastify, SQLite, Vitest, and Playwright. The CLI and platform share the scan pipeline. Warm scans reuse compatible extraction observations and rebuild conclusions against current files.

## Diagnostic scope and limitations

StackSentry detects supported unresolved imports, cycles and workspace dependency issues. System rules cover standalone Compose host-port overlaps and undefined dependencies, exact package policies and module environment contracts. Opt-in deployment contracts add target-port, client-origin, internal hostname and direct-route advisories.

The initial scope is JavaScript and TypeScript, a bounded Dockerfile subset, and explicitly scoped standalone Compose. Dynamic module resolution and routing, effective Compose overlays and interpolation, runtime network state and service readiness remain outside supported analysis. Incomplete evidence can suppress findings. Static findings describe what the evidence supports.

## Testing and security

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:coverage
node tools/verify-deployment.mjs
```

The [engineering workflow](docs/engineering/development-workflow.md) documents compiled and browser checks. The deployment verifier exercises 66 labeled scenarios and an incremental comparison. These are controlled results. See the [project status](docs/engineering/project-status.md) for hosted checks and open gates.

The scanner treats repository content as untrusted data, never executes analyzed code, and does not start target containers. The dashboard uses loopback, bearer authentication and explicitly authorized roots. Local SQLite history is unencrypted, filesystem containment is best effort, and full reports can include sensitive identifiers. Use the redacted CLI summary when sharing counts. [Threat model](docs/security/local-platform-threat-model.md)

## Production readiness

The [completion roadmap](docs/engineering/product-completion-roadmap.md) tracks acceptance gates. [Verification and model evaluation](docs/engineering/production-execution.md) distinguishes local inference from fixture checks and hosted CI. For a local GGUF model use the [llama.cpp workflow](docs/engineering/agent-investigation-demo.md#local-gguf-inference).

## Roadmap

Broader static configuration support, stronger containment, and deeper diagnostic evaluation are open engineering work. The [isolated remediation walkthrough](docs/engineering/remediation-walkthrough.md) covers a single Compose target correction with a reviewed unified diff, explicit approval, static verification and rollback. Automatic instrumentation, edits to original files and target command execution remain outside scope. StackSentry is under active development. StackSentry’s original code is [MIT licensed](LICENSE). Third-party dependencies retain their own licenses. See the [private candidate verification guide](docs/engineering/release-checkpoint.md).

## Runtime observations

Select a completed scan and open **Runtime** to authorize an expiring session, import sanitized HTTP trace metadata, compare directed paths with declared service communication and inspect cited findings. Local inference is optional. The [walkthrough](docs/engineering/runtime-intelligence-walkthrough.md) uses synthetic traces. Review the [accepted input subset](docs/specifications/runtime-intelligence.md) before importing anything. No application execution, network capture or hosted runtime processing is involved.
