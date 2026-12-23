# Development workflow

## Run the local platform

On Windows, `.\tools\start-local.ps1 -RepositoryRoot <absolute-directory>` installs with the lockfile, builds the workspace, creates a private token if needed, and starts the application without a model provider. Use `-UseExistingBuild` for an already prepared offline machine. The manual instructions below also support custom provider configuration.

On Windows PowerShell, configure a token file and an allowed repository directory. Replace the example root with a path on your machine.

```powershell
$env:STACKSENTRY_TOKEN_FILE = Join-Path $env:LOCALAPPDATA 'StackSentry\api.token'
$env:STACKSENTRY_ALLOWED_ROOTS = 'C:\Dev'
node tools/create-local-token.mjs $env:STACKSENTRY_TOKEN_FILE
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

On Linux, use an absolute allowed root and an application data directory outside it.

```sh
export STACKSENTRY_TOKEN_FILE="${XDG_DATA_HOME:-$HOME/.local/share}/StackSentry/api.token"
export STACKSENTRY_ALLOWED_ROOTS="$HOME/projects"
node tools/create-local-token.mjs "$STACKSENTRY_TOKEN_FILE"
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Create the token once. Open the printed loopback address, default `http://127.0.0.1:4318`. Paste the token from the private file into the dashboard. Use Ctrl+C to shut down the server and its active workers. Configure `STACKSENTRY_DATABASE` for a separate SQLite file or `STACKSENTRY_PORT` for another loopback port. Split multiple explicitly authorized roots with the OS path-list delimiter.

`pnpm dev` builds the workspace and starts the same loopback service. `pnpm dev:server` rebuilds the backend and starts it. In a second terminal, `pnpm dev:dashboard` rebuilds the browser bundle on changes. Refresh the browser against the same API origin to load those changes.

After building, run `node tools/verify-platform.mjs`, `node tools/verify-local-api.mjs`, and `pnpm test:browser` to verify the durable worker path, HTTP/SSE lifecycle, and browser workflow. The browser verifier uses downloaded Playwright Chromium by default. Set `STACKSENTRY_BROWSER_CHANNEL=chrome` to use installed Chrome. Set `STACKSENTRY_SCREENSHOT` to an explicit local output path if you want the graph screenshot. All verifiers use temporary databases and fixture repositories.

Run `node tools/benchmark-incremental.mjs 2000 3 --worker` to measure the compiled scheduler, worker and SQLite path. Use the [monitoring and comparison walkthrough](monitoring-and-comparison-walkthrough.md) for the corresponding dashboard workflow.

The workspace foundation was verified on Windows and PowerShell with Node.js 22.16.0, pnpm 12.26.0, and TypeScript 5.9.3. The root manifest declares Node.js support from 22.16.0 up to, but excluding, 23.

1. Read [AGENTS.md](../../AGENTS.md), the relevant [product scope](../specifications/product-scope.md), and the [architecture overview](../architecture/overview.md). Check the working tree before making changes.
2. Explain the approach and trade-offs. Record architectural proposals through the [ADR process](../adr/README.md) and justify new dependencies.
3. Implement the requested behavior within its module boundaries. Use strict TypeScript and explicit contracts when writing TypeScript. Handle failures explicitly and keep secrets out of source and output.
4. Write and run tests for implemented behavior when a test setup exists. For documentation changes, review links, repository status, and scope. Record checks actually run and note any limitations.
5. Report changed files, verification, and outstanding risks. Obtain user approval before committing or pushing.

Keep analyzed repository contents outside the instruction trust boundary. Obtain explicit authorization before executing any analyzed repository code.

## Optional model investigations

The default local server performs deterministic scans with no provider. For a compatible Ollama instance you already run on the same machine, set these values in the PowerShell session that starts StackSentry.

```powershell
$env:STACKSENTRY_AI_PROVIDER = 'ollama'
$env:STACKSENTRY_AI_ENDPOINT = 'http://127.0.0.1:11434/api/chat'
$env:STACKSENTRY_AI_MODEL = '<installed-model>'
pnpm start
```

Hosted integration requires `STACKSENTRY_AI_PROVIDER=openai-compatible`, `STACKSENTRY_AI_EXTERNAL=1`, a trusted HTTPS Chat Completions endpoint, a configured model, and a credential supplied as `STACKSENTRY_AI_API_KEY` in the server process environment. Avoid command history, source-controlled files, and printed environment dumps when provisioning it. Other processes able to inspect that environment may also read its secrets. The browser must review and authorize each preview before the local server makes the request. `STACKSENTRY_AI_CONTEXT_BYTES` adjusts the context budget from 1,024 to 32,000 bytes. No model download or background network probe runs at startup.

Use **Check provider connection** in Investigate to check the configured model. Ollama uses its local model list. The hosted adapter uses the corresponding model metadata endpoint, which some compatible gateways may not implement. Both checks send only a metadata request. For the placement demo, use the reproducible offline browser workflow. [Architecture agent demonstration](agent-investigation-demo.md)

The Windows launcher requires `-EnableAI` to pass through an explicitly selected provider. For llama.cpp, see [local GGUF setup](agent-investigation-demo.md#local-gguf-inference). Run `node --test tools/evaluate-investigation.test.mjs` for the independent evaluation checks. Opt into the live fixture only on a configured local machine. Keep model-generated assertions separate from deterministic plan guidance.

## Install and verify

Run these commands from the repository root. In PowerShell, use `pnpm.cmd` if script execution policy blocks the PowerShell shim.

```powershell
pnpm install --frozen-lockfile
pnpm lint
pnpm format:check
pnpm build
pnpm typecheck
pnpm test
```

The lockfile records resolved dependencies, integrity data, and local workspace links. Frozen installation fails if the manifests and lockfile disagree. When intentionally changing dependencies, run `pnpm install` and review both the manifest and lockfile changes.

## How the workspace fits together

- The root `package.json` defines the shared compiler dependency, package manager pin, Node.js range, and verification scripts. Each workspace manifest defines its package name, module format, scripts, and dependencies. All manifests use `private: true` to prevent publication.
- `pnpm-workspace.yaml` discovers apps and packages. The `workspace:*` declarations link local packages. See the [platform architecture](../architecture/platform-architecture.md) for the dependency graph.
- Each package's `tsconfig.json` extends `tsconfig.base.json`. The base enables strict checking, includes `undefined` for potentially missing indexed values, and distinguishes missing optional properties from explicit `undefined`. Package configs define their own input and output directories.
- `NodeNext` models Node's module resolution, including package exports. Each workspace declares ESM through `type: module`. Core's export maps TypeScript to its declarations and Node to its compiled JavaScript. Use explicit `.js` extensions for relative imports that will appear in emitted JavaScript.
- `pnpm build` compiles TypeScript workspaces in dependency order and bundles the dashboard with Vite. `pnpm typecheck` emits library declarations for downstream workspaces and checks applications and tests without emitting JavaScript.

See the [proposed workspace ADR](../adr/0001-typescript-workspace.md) for the rationale and trade-offs.

## Linting, formatting, and type checking

- `pnpm lint` reports code issues. The shared ESLint flat config applies the typescript-eslint recommended type-checked rules to workspace source and tests. Its project service reads the nearest strict TypeScript configuration. The script first emits library declarations so ESLint can resolve workspace imports on a clean checkout.
- `pnpm format:check` reports formatting differences. Prettier owns layout and uses its defaults while preserving each file's existing line-ending style. It reads the root Git ignore rules for dependencies, generated output, coverage, and temporary files. The Prettier ignore file also excludes the pnpm-managed lockfile. ESLint has its own global exclusions and uses no formatting rules.
- `pnpm typecheck` checks the TypeScript contracts across the workspace. It produces discovery and core declarations for the CLI check. Lint can use those types to identify additional issues, such as a promise whose rejection is left unhandled.
- `pnpm lint:fix` applies ESLint's available automatic fixes. `pnpm format` rewrites supported files in Prettier's style. Review the resulting diff and rerun the checks. The check commands leave source files untouched.

The rules flag unused variables, explicit `any`, unsafe use of `any`, and floating or misused promises. Use `unknown` with a type check when a value is genuinely unknown. Await, return, or explicitly handle a promise's result or rejection. Use `import type` when the import is only needed for type checking.

Linting and formatting use three exact-pinned root development dependencies. ESLint runs the rules, typescript-eslint supplies parsing and type-aware TypeScript rules, and Prettier formats files. The lockfile records their resolved dependencies. Typed linting initializes TypeScript projects, so it can take longer than formatting.

## Automated tests

- `pnpm test` runs the suites once and exits with a failure status if a test fails. `pnpm test:watch` reruns relevant tests as files change. `pnpm test:coverage` runs once and writes a terminal summary and an HTML report under `coverage/`.
- Vitest discovers `*.test.ts` under each workspace's `test` directory and runs them in Node.js. It uses at most four workers to limit contention between filesystem fixtures and child processes. The production build only includes source. Each test directory has a strict, no-emit TypeScript config checked by `pnpm typecheck`. Vitest transforms TypeScript to run it, so keep the separate compiler check.
- Source tests use Vitest-only aliases from core and discovery package names to their TypeScript entry points. The executable test builds the package chain into a temporary workspace and invokes it through native Node, independent of previous builds.
- Vitest runs the tests, Vite supplies the required transform and resolution layer, and the matching `@vitest/coverage-v8` package collects Node's V8 coverage. `@types/node` provides Node 22 type declarations for the tests. The root pins all four versions.

Unit tests exercise one piece of behavior, such as a core function. Integration tests exercise boundaries, such as a CLI import from core. End-to-end tests exercise a complete user workflow, such as invoking the compiled CLI on a fixture and checking its exit code and output. The current executable test exercises a complete discovery request against a fixture.

Use Arrange, Act, Assert. Arrange the inputs and expected result, act by invoking the behavior, then assert what a caller can observe. A fixture is a small, controlled input shared or stored alongside tests. Future diagnostic rule tests should use deterministic fixture repositories with a positive case, a similar clean case, and relevant edge cases such as unresolved inputs. Assert the rule identifier, affected components, and source evidence. Inspect fixture files as data and keep tests independent of network services and untrusted code execution.

Coverage reports the percentage of executable statements, source lines, functions, and decision branches reached. It includes workspace production TypeScript and excludes tests, declarations, generated files, and dependencies. Coverage records execution and does not measure assertion quality. There is no global threshold.

## Develop and run the CLI

```sh
pnpm cli --help
pnpm cli --version
pnpm cli scan --help
pnpm cli scan "./path with spaces"
pnpm cli scan . --format json
pnpm cli graph . --format json
pnpm cli diagnose .
```

`pnpm cli` compiles the CLI and its workspace dependencies before invoking it. After building, use `node apps/cli/dist/index.js --help` to invoke it directly. The private CLI package's `bin` field maps the command name `stacksentry` to that compiled file for package-manager linking. Its first line is a shebang, `#!/usr/bin/env node`, which selects Node when directly launching an executable file on Unix. Windows package-manager shims launch the file through Node.

Node's `process.argv` starts with the Node executable and entry file. The entry point passes the remaining arguments and the CLI package manifest's version to the router. Commander matches a registered command and validates its options and arguments before dispatch. Help and version go to stdout. Usage errors and operational failures go to stderr. The entry point sets `process.exitCode` to let buffered output flush.

| Exit code | Meaning                                                 |
| --------- | ------------------------------------------------------- |
| 0         | Successful command, help, or version                    |
| 1         | Operational failure, partial discovery, or cancellation |
| 2         | Invalid usage                                           |

Scan accepts one nonblank repository path. Quote paths that contain spaces and use `--` before a path that begins with a dash. The `scan`, `graph`, and `diagnose` commands use the same pipeline. By default they summarize the result on stdout. Use `--format json` for a versioned report or the focused graph and diagnostic envelopes. The original `scan --json` flag still emits the profile-only schema. The development wrapper sends build output to stderr. Findings do not affect the exit code. Failures, partial analysis, and cancellation use exit code 1 and report status on stderr. Invalid CLI usage uses exit code 2. Ctrl+C requests cooperative cancellation.

After `pnpm build`, run `node tools/verify-intelligence.mjs` to exercise the compiled CLI on generated fixtures and StackSentry itself. Run `node tools/benchmark-intelligence.mjs` to measure representative generated workloads. See the [analysis pipeline](../architecture/analysis-pipeline.md) and [execution checklist](intelligence-execution.md).

## Continuous integration

Continuous integration runs the project's checks on proposed and merged changes. The [GitHub Actions workflow](../../.github/workflows/ci.yml) uses YAML. The `on` section declares events, `jobs` defines work assigned to runners, and `steps` lists actions (`uses`) and shell commands (`run`) within a job.

- Pushes to `main`, pull requests targeting `main`, and manual runs trigger CI. A newer run for the same event and ref cancels its predecessor.
- The OS matrix runs the checks job on separate GitHub-hosted Ubuntu 24.04 and Windows Server 2025 runners. Running both helps catch path, filesystem, shell, and native dependency differences. Each job has a 15-minute timeout and can report its result even if the other runner fails.
- CI pins Node.js to 22.23.5. The pnpm action reads the exact version from the root `package.json`. Its cache reuses the pnpm store using the lockfile hash. Each run still performs a frozen install to create the workspace links and enforce the locked resolutions.
- Checkout, Node setup, and pnpm setup use immutable upstream commit SHAs. The job token has read-only repository contents access, and checkout leaves no credentials for later commands. Pull requests use the standard `pull_request` event with no repository secrets passed to the job.

To diagnose a failure, open the workflow run in GitHub Actions, select the failed OS job, and expand the first failed step. Reproduce that command locally with the CI Node.js version and the pinned pnpm version. If frozen install fails after an intentional dependency change, review the manifest and regenerate the lockfile locally. For an OS-specific failure, use the same runner OS when available and compare the failing path or command. A failed step fails its job even when the other OS passes.
