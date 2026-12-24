# M10 through M13 local acceptance checkpoint

On 2026-12-24 the incoming working tree contained 59 modified tracked files and 34 untracked files. A private checkpoint copy preserved 262 source and configuration files before M14 work, including pending changes. Its content fingerprint was `68d9e8eb800d8e10547b5372f41ec0a95880ff47865ec72d4db0893ad4d3503c`. Compute SHA-256 over sorted UTF-8 relative paths, each followed by a zero byte and the raw SHA-256 of its exact bytes. Line endings matter. This fingerprint identifies the local copy only. The last confirmed hosted revision remains [2ff5fee](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/51303392516). No newer hosted run is claimed.

| Milestone | Review and residual risk                                                                                                                                          |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M10       | Local model investigations use bounded evidence and separate hosted disclosure approval. Model claims still need human review.                                    |
| M11       | Operators authorize runtime imports and mappings. Unmapped activity stays uncertain. Verify retention and revocation independently of static history.             |
| M12       | Only approved isolated Compose target edits are supported. Transaction checks cover stale scans, foreign files and rollback. Filesystem races remain.             |
| M13       | The owner approved ADR 0020 on 2026-12-24. The bounded projection retains partial status and requires no new database schema. Dynamic resolution remains limited. |

## Local verification

Windows, Node 22.23.5 and pnpm 12.26.0 passed frozen install, build, typecheck, lint, formatting, 180 tests and coverage (65.53% statements, 60.79% branches, 52.02% functions, 67.67% lines). Dashboard, compiled intelligence, platform, API, deployment, system, advanced, mock investigation demo, evaluation tests, runtime benchmark and remediation browser checks passed. [Prior live evaluation](advanced-intelligence-execution.md) remains historical.

The isolated run of tools/benchmark-advanced.mjs followed the build and preceded other quality checks, downloads and archive evaluation. Elapsed times in milliseconds exclude SQLite. Warm means a reused extraction cache. Windows filesystem time remains variable.

| Files         | Parsed |    Cold |   Warm | Cold reads |
| ------------- | -----: | ------: | -----: | ---------: |
| 100           |    100 |    1336 |  160.5 |     1231.9 |
| 1000          |   1000 | 12731.6 | 2200.8 |    12121.2 |
| 5000 partial  |   2000 | 24355.9 |   4675 |    23012.3 |
| 10000 partial |   2000 | 13335.8 | 2770.8 |    12305.9 |

## Owner-authorized real source samples

Public tag archives were read as regular data, without installing dependencies, loading plugins or running repository code. The following observations are manual spot checks, with no exhaustive ground truth.

- [Express 5.1.0](https://github.com/expressjs/express/tree/cd7d4397c398a3f3ecadeaf9ef6ac1377bd414c4) had 225 discovered files, 142 parsed, 389 module rows and zero diagnostics. In examples/content-negotiation/index.js the relative db import on line 5 resolved correctly. The GET handler on line 9 was missed. The example loads the framework through a relative self-import and assigns the app through module.exports. Zero endpoint rows should not be interpreted as absence of routes.
- [Mongoose 8.15.0](https://github.com/Automattic/mongoose/tree/4c7bdaa4c1536d742bcced7b3be854449a2641b7) had 727 discovered files, 556 parsed, 32 database rows and three endpoints. The three literal GET registrations in examples/express/connection-sharing/app.js lines 11–13 match. Of four module-cycle reports, source confirms the cast → schema/index → schema/array → cast loop, document → types/arraySubdocument → types/subdocument → document, and model → helpers/model/applyMethods → model. Some require calls are lazy. The fourth points to the package self-import in types/index.d.ts line 34. Count this as a potential false positive for a runtime-cycle interpretation. It is declaration evidence only.
- [TypeScript 5.9.3](https://github.com/microsoft/TypeScript/tree/c63de15a992d37f0d6cec03ac7631872838602cb) was deliberately limited to top-level files and src. The scan was partial with 755 files discovered and 103 parsed, 255 module rows, 7,413 symbol rows and three cycle findings. The compiler namespace re-export at src/compiler/_namespaces/ts.moduleSpecifiers.ts line 3 resolved to the .ts implementation. The deprecatedCompat namespace re-exports deprecations, which imports from the same namespace. This confirms a static cycle. The other two groups were not independently established.

The sample identifies coverage limits and does not establish release precision. No staged changes, generated product outputs or common hardcoded key signatures were found in the reviewed sources. The local checkpoint awaits authorized commit and push and hosted Windows and Ubuntu verification of the exact published SHA.
