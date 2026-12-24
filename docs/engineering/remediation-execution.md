# M11 reliability and M12 isolated remediation

[Pre-change checkpoint](m11-release-checkpoint.md) · [Owner walkthrough](remediation-walkthrough.md) · [Decision](../adr/0019-isolated-remediation.md) · [Architecture diagram](../architecture/remediation-engine.md) · [API](../specifications/remediation-engine.md)

## Implementation map

- Core safe-reader, scan, static-analysis, infrastructure and system-policy collect eligible source hashes during authorized reads. Jobs projection and storage types carry optional fingerprints. Stored history remains readable. Missing identities block previews.
- Server patch owns v1 contracts, eligibility, generation and validation. Server remediation owns routes and isolated writes. SQLite migration 4 adds conditional transitions, history, scan protection and a repository lease. Dashboard investigation and remediation views keep advice separate from approval.
- Runtime intelligence times analysis. Server runtime, investigation prompt and provider normalization check local access, event citations, structured counts, percentages and relationship fields. General model prose remains fallible. No model tool writes files. No new external dependency was needed.
- Patch, storage, provider, investigation and runtime tests cover the boundaries. The compiled remediation verifier creates its own deployable shape and its own expected destination independently of the scanner. No fixture code runs.

## Runtime concurrency

A synchronous import reads an authorized session, validates the whole batch and computes the next immutable revision. The API checks root access and expiry again. SQLite atomically updates payload and projection only for the preceding revision, same scan, session ID and expiry. Only creation uses INSERT. A concurrent winner, purge, revoked session or deleted parent prevents a stale UPDATE from recreating the row. Replaying identical bytes is idempotent. Reusing a batch ID with different bytes conflicts. A local model answer must still match the session revision and access scope after inference.

The server serializes synchronous JavaScript on one event loop. Overlapping HTTP requests test ordering, while stale revision and restart tests exercise durable conflict handling. There is no distributed lock against external filesystem or authorization changes between checks. One active server per store is assumed.

## Measured costs

Windows, Node 22.23.5, one synthetic pair, up to 5,000 events per batch, with other checks and inference active. Times are milliseconds. Validation, correlation, graph, diagnostic and write columns accumulate over the session. Reads include JSON decoding. RSS is the process high-water mark across the ascending workload. Timings exclude some orchestration and serialization work.

| Events | Validate | Correlate |  Graph | Diagnose |  Persist | Full read | Summary | Peak KiB |
| -----: | -------: | --------: | -----: | -------: | -------: | --------: | ------: | -------: |
|  1,000 |    27.51 |      0.16 |   2.80 |     1.10 |    23.99 |      4.53 |    1.63 |   50,736 |
| 10,000 |    86.75 |      0.07 |  14.72 |     0.35 |    85.84 |     41.98 |    1.66 |   77,308 |
| 50,000 |   518.65 |      0.25 | 164.31 |     0.56 | 1,287.45 |    175.68 |   10.70 |  181,312 |

At 50,000 events the payload was 9,280,829 bytes. Full rewrites remain expensive. The summary projection avoids decoding the events on graph, summary, coverage and findings reads. It duplicates bounded analysis metadata and adds write cost. Old sessions fall back to the original document. Event inspection and imports still read the full payload. Repeat with `node tools/benchmark-runtime.mjs` before considering normalization.

In the Windows browser verifier's separate API scenario a 126-byte diff took 78 ms through approval, 229 ms to apply and statically check and 134 ms through replay rejection and rollback. These timings include assertions and requests. They exclude the initial scan, AI and human review. They are samples, not latency guarantees.

## Adversarial and recovery checks

The fixture uses web, API and worker services, port 4321 published to 8123 and a listener on 8899. An authenticated scenario checks digest tampering, premature or replayed application, rejection, concurrent plans, missing bearer, disallowed repository, cross-scan reads and traversal fields. A controlled edit after the first isolated write forces rollback and preserves the operator edit. Another case inserts an unexpected file and checks refusal until the test owner removes it. An unrelated missing import outside the projection forces a failed comparison and automatic rollback.

The interruption scenario records APPLYING before mkdir. A separate database reopen test checks an active VERIFYING lease. These exercise recovery states without killing a live process. Tests also cover changed, deleted, replaced, linked, oversized and binary inputs, duplicate hunks and CRLF preservation. See [remaining work](technical-debt.md) before broadening write scope.

## Independent live evaluation

The temporary fixture used local llama.cpp with Meta-Llama-3.1-8B-Instruct Q4_K_S under the alias `llama-local`. No external inference or model download. Reproduce with `node tools/verify-remediation.mjs --live`. Scoring checks expected values, abstentions and citations against the synthetic input. It cannot establish general semantic accuracy.

| Question focus            | Final observation                  | Elapsed ms |
| ------------------------- | ---------------------------------- | ---------: |
| Observed failure          | 503 in the busy sample             |     18,591 |
| Sample and error rate     | 1 of 21, 4.76%                     |     12,686 |
| Latency                   | p95 values 450 and 45 ms           |     20,244 |
| Static agreement          | Declared and observed, 21 requests |     15,195 |
| Mapping                   | Ambiguous second pair              |     19,346 |
| Coverage                  | Incomplete                         |     13,177 |
| Proof of cause            | Insufficient evidence              |      7,714 |
| Invented R794             | Rejected before model invocation   |          9 |
| Static and observed ports | 8123 versus 8899                   |     17,939 |

All nine checks matched in the final run. Eight involved inference. Earlier iterations scored 6, 8, 7, 9 and 8 of 9. Structured relationship and metric outputs now require matching values in the referenced aggregate. The free-text numeric guard distinguishes status codes from request counts. Some invalid responses are rejected at the API. These runs included implementation changes and are not identical trials.

The separate static investigation took 24,662 ms and cited 8899. The application selected and executed `get_service_configuration`. This does not demonstrate independent model tool selection. The deterministic strategy checked the original evidence again. It produced a 126-byte diff and left 4321 unchanged. The live run took 71 ms through approval, 146 ms for isolated application and rescan, and 33 ms through rollback. A verified static mapping cannot establish that the sampled HTTP failure was caused or fixed by the mapping.

## Final local gates

Windows and Ubuntu WSL used Node 22.23.5 and pnpm 12.26.0. Both passed frozen install, build, typecheck, lint, format check, 167 tests in 23 files, coverage, dashboard browser tests, compiled intelligence, platform, local API, deployment and system checks, the offline demo, three evaluation tests, runtime benchmark and remediation browser verifier. Windows reran affected checks after fixing import syntax, formatting, a restart test that expected an exception instead of a false return, and an incomplete test snapshot. The final API regression removes repository access or deletes the session between lookup and persistence.

Vitest reported 63.39% statements, 58.45% branches, 49.58% functions and 65.31% lines on both platforms. Statement coverage declined from 65.14%. Server remediation measured only 5.67% statements and runtime routes 34.37%. The separate compiled HTTP and browser checks do not contribute to these counters. Add instrumented fault injection and broader route tests before release.

The first live Chrome run timed out opening the graph after a concurrent rebuild. A fresh run against stable assets passed all thirteen questions with eleven matches and two intended abstentions, then completed graph navigation, comparison and monitoring. Median elapsed time across all thirteen was 24,649 ms. Live inference ran on Windows only, using the installed model and Node 22.16.0. Offline runs used mock answers and real application tools.

Ubuntu WSL repeated the API scenario in 15.27 ms through approval, 37.78 ms for apply and static checks and 14.72 ms through rollback. The workloads ran under different host loads. Do not infer an OS speed ranking.

| WSL events | Validate ms | Correlate ms | Graph ms | Diagnose ms | Persist ms | Full read ms | Summary ms | Peak KiB |
| ---------: | ----------: | -----------: | -------: | ----------: | ---------: | -----------: | ---------: | -------: |
|      1,000 |        5.59 |         0.03 |     0.44 |        0.07 |       1.55 |         1.25 |       0.08 |   62,304 |
|     10,000 |       29.86 |         0.02 |     5.09 |        0.04 |      20.03 |        11.20 |       0.17 |   95,388 |
|     50,000 |      186.16 |         0.10 |    63.25 |        0.13 |     337.37 |        57.09 |       2.27 |  219,176 |

The changed-file review found no tracked test outputs or common private-key and provider-key signatures. Pattern checks cannot rule out every secret. No dependency or lockfile change was required beyond the incoming M10/M11 workspace. Hosted verification still applies only to 2ff5fee. Keep M10, M11 and M12 open for release review. Next, build an independently labeled M13 resolver corpus for TypeScript aliases and re-exports with explicit ambiguous and unsupported outcomes.
