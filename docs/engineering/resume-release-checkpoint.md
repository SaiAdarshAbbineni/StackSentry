# SS-RESUME-RELEASE-001

## Windows checkpoint before dashboard changes

Hosted Windows failed at monitor inventory with `ROOT_LINK` and reported an NTFS temporary volume. The registration and fixture used JavaScript `realpathSync` while discovery used the native resolver. The fix aligns registration and the trusted fixture temp parent with the native resolver. Both root authorization and storage still require the supplied path to match its canonical location. Discovery still rejects links at every path segment. The original log did not identify the offending segment. [Hosted Windows job](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48981188461/job/150654195282)

Before dashboard edits, frozen install, build, typecheck, lint, formatting and all 117 tests passed on local Windows. All 11 API tests passed in a separate focused run. The new test rejects a junction or symlink in an ancestor of a repository path and permits the canonical directory. The existing native monitoring test still checks startup and change delivery. Hosted verification requires a run of the corrected code.

## Local release verification

Windows and Ubuntu WSL used Node 22.23.5 and pnpm 12.26.0. Frozen install, build, typecheck, lint, formatting, all 117 tests and all five compiled verifiers passed on both. Line coverage was 67.28% on both platforms. The manual Ubuntu startup served the dashboard and required the local token. The Windows launcher created a token when absent, preserved it on a second start and authenticated HTTP requests.

The existing Chrome browser suite and the offline demo browser verifier both passed on Windows. The offline demo registered a copy of the bundled fixture, displayed the declared communication and port advisory, showed the Compose and TypeScript evidence, and recorded one removed finding after the correction. The renderer captured overview, system architecture, evidence, monitoring and comparison. The verifier checks that visible screenshot content contains neither the fixture's absolute temp path nor the session token.

The hosted Windows failure remains a release gate. Local tests cover the native resolver alignment and preserve rejection of supplied aliases. Runtime behavior and unsupported deployment forms remain outside the demo's claims.
