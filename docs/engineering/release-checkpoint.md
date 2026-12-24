# Private candidate checkpoint · 24 December 2026

The owner accepted the [architecture records](../adr/README.md) within their stated limits and the [v1 scope](v1-release-scope.md). MIT covers StackSentry's own code. The candidate is unsigned and private. Source checks and public release authorization are separate.

## Build and verify

Use a clean trusted checkout, Node 22.23.5, pnpm 12.26.0 and Python 3.11 or newer. Use python3 on Ubuntu if needed.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:coverage
pnpm test:browser
node tools/verify-recovery.mjs
node tools/verify-remediation-restart.mjs
node tools/verify-remediation.mjs --browser
node tools/verify-developer.mjs --samples --browser
node tools/verify-demo-browser.mjs --ai
python tools/package-candidate.py
python tools/verify-candidate.py
```

Browser checks require an available Playwright browser. Use STACKSENTRY_BROWSER_CHANNEL=chrome for an existing Chrome installation. CI runs the nonbrowser recovery, Git and packaging checks in addition to the existing matrix. No release upload step was added.

The packager traverses the pinned runtime dependency tree, includes compiled workspace output, dashboard notices and the license, and writes a sorted ZIP and SHA-256 sidecar under ignored dist. Use [installation and recovery instructions](candidate-install.md). The verifier checks hashes before extracting into an empty directory and runs CLI help and scan, serves the dashboard on loopback, rejects anonymous operations access and completes a real worker scan. The runtime needs no registry or dependency install. The test did not use a network-isolated VM.

| Local platform | ZIP bytes | Extracted CLI help | SHA-256 of tested ZIP                                              |
| -------------- | --------: | -----------------: | ------------------------------------------------------------------ |
| Windows x64    | 6,788,356 |           1,996 ms | `681e0871d80940e75999fa6806518d97373ec74b5d581e777938a3c106bdfef7` |
| Ubuntu x64 WSL | 6,788,358 |             475 ms | `33fc3dd9bf582f7fdbe040d20ce0f5ae03366d1bda75cf3bcd581cea39b4264b` |

Two packaging passes per platform matched on identical build inputs. These are local measurements and hashes. Separate toolchains, compression libraries or source line endings can produce different bytes. The manifests inventory 68 dependency entries including nine private workspaces and six bundled frontend dependencies. External metadata used MIT, ISC, BSD-3-Clause and Apache-2.0 identifiers. Original project licensing is in the root LICENSE. Archive checks for common credential patterns and unexpected file types are limited. Complete independent provenance, dependency advisory and notice review before redistribution.

## M16 controls and drills

The authenticated GET /api/v1/operations returns version 1 process-lifetime scheduler counters, the active count, concurrency and queue limits and failure-code counts. These contain no paths, IDs, prompts or tokens. Submission counts exclude recovery of older queued jobs. Capacity rejection includes full storage. Terminal counts reflect durable completion, including recovered queue work. Use scan records for history.

The reader rejects multi-link inputs and rechecks pathname, link count, identity and modification metadata. In 32 directory swaps per OS the fixture never returned outside contents. One Windows run accepted 122 approved reads and rejected 40 attempts. One WSL run accepted two and rejected 160. Interleaving changes these counts. Windows can lock a directory while reads complete. These checks cannot ensure atomic containment.

The recovery verifier exited in the middle of an actual transaction upgrading schema 1, confirmed rollback and integrity, upgraded to schema 4, restored a stopped backup and upgraded again. The remediation verifier killed a child after its APPLIED record was durable. With a restarted service, explicit rollback removed only the isolated files. It checked the original Compose target. POSIX privacy was checked. Windows directory ACLs still require a trusted parent. Other write interruption points need separate evidence.

## Local checks and measurements

Windows and Ubuntu WSL passed frozen install, build, typecheck, lint, formatting, 189 tests in 26 files, coverage and browser checks. Coverage was 61.87% statements, 57.39% branches, 48.13% functions and 63.87% lines in the M16 run. Later UI changes were separately built and exercised. Compiled intelligence, platform, local API, deployment (66 cases), system, advanced, runtime benchmark, remediation, developer integration, offline AI and evaluation checks passed. Eight advanced incremental mutations matched fresh scans. The new browser scenarios exercised empty and unsupported input, snapshot switching, cancellation, worker timeout and session expiration. Snapshot switching took 13 ms on Windows and 15 ms on WSL in one run.

The Windows llama.cpp repeat on the installed Meta-Llama-3.1-8B-Instruct Q4_K_S model matched 11 questions and abstained on two as expected. Matched cases took 9.22–35.85 seconds. The synthetic runtime answer passed. This used application-directed tools and predates final UI-only changes. No second local provider was installed or downloaded.

### Worker sample

Run `node tools/benchmark-incremental.mjs 100 5 --worker`. Five repetitions per scenario. Times in milliseconds are medians with ranges for wall time. Memory is the measured RSS range in MiB. Time to first progress includes scheduling and worker initialization. Separate stage medians do not sum to wall time.

| Environment       |   Wall (range) | First progress | Read | Other static analysis | Storage finish |     RSS |
| ----------------- | -------------: | -------------: | ---: | --------------------: | -------------: | ------: |
| Windows full      | 926 (861–1724) |            529 |  297 |                    65 |             13 | 135–151 |
| Windows unchanged |  217 (186–595) |             14 |  145 |                    12 |             18 | 140–155 |
| WSL full          |  591 (540–699) |            366 |  130 |                    53 |              3 | 212–237 |
| WSL unchanged     |  170 (150–174) |              1 |  123 |                    10 |              3 | 216–239 |

Runs overlapped other local work. At 10,000 synthetic files, only 2,000 sources were parsed and both platforms reported partial coverage. Full and warm scan samples took 30.56 and 8.78 seconds on Windows, 4.92 and 4.01 seconds on WSL. Windows cold source reads alone took 28.59 seconds. Investigate read variability before changing worker concurrency. A 50,000-event Windows runtime sample spent 746 ms on database work. These are observations, not service guarantees.

## Remaining scope

See the [milestone matrix](product-completion-roadmap.md) and [risk register](technical-debt.md). Independent real-project accuracy measurement, additional model compatibility, native assistive technology, editor trust and cancellation, host containment and sustained stress remain open. Do not claim production certification, authenticated archives, or public release. The previous confirmed hosted baseline is [f24c906](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/51606351856). Check each later SHA independently.
