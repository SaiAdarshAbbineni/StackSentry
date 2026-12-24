# M15 execution record · 24 December 2026

[Incoming checkpoint](checkpoint-m14.md) · [Audit](product-experience-audit.md) · [Architecture](../architecture/product-experience.md) · [Walkthrough](product-experience-walkthrough.md) · [Proposed v1 scope](v1-release-scope.md)

## What changed

The dashboard adds themed navigation, snapshot recovery after reconnecting, a disposable first scan, direct system findings, evidence expansion, graph focus, API and data review, clearer runtime and remediation states, authorized policy inspection and operator-enabled Git comparisons with local exports. The editor checks evidence against the latest review and normalizes Windows drive letters. Existing analysis and authorization remain in the service and core. No new M15 runtime dependency.

## Local validation

Windows and Ubuntu WSL used Node 22.23.5 and pnpm 12.26.0. Frozen install, build, lint, typecheck, tests, coverage and dashboard browser checks passed locally. Both ran 186 Vitest tests across 26 files. Final local coverage on both was 61.76% statements, 57.23% branches, 48.03% functions and 63.77% lines. This is a decline from M14. Browser and host checks run outside Vitest instrumentation.

The local suite included the compiled intelligence, platform, local API, deployment, system and advanced verifiers, offline AI browser demo, evaluation tests, runtime benchmark, remediation browser verifier and developer integration verifier. It exercised monitoring and restart history, synthetic runtime import and deletion, cited mock answers, isolated preview, approval, verification, rollback, interrupted state, stale source and failed static verification. At 50,000 synthetic runtime rows the Windows benchmark reported 1,353 ms database time and 186 ms query time. This is one sample.

Run `node tools/verify-developer.mjs --samples --browser` after building with Playwright available. The test exercises real temporary history, registration, evidence, filters, policy authorization, theme, refresh, Git comparison, impact paths and downloaded JSON. It rejects missing consent, bad revisions, unauthorized access, historical policy and changed configuration. The initial run uncovered missing policy fingerprints on non-port scans and duplicate React keys. Linux also exposed unset worker temp variables being converted to the literal string undefined. The corrected worker uses the OS temp directory. The repeated browser journey passed on both systems. Earlier formatting checks flagged two server files, which were formatted.

## Measurements

A Windows run of the actual demo launcher reached the warning 1.36 seconds after navigation and opened evidence at 1.54 seconds. After opening the page, enter the private token, submit and select Register and scan demo. A fourth action opens evidence. This measures automation on a built checkout and running service. It excludes installation, startup and human token retrieval. Ctrl+C removed the temporary directory.

| Browser measurement in ms | Windows Chrome | Ubuntu WSL Chromium |
| ------------------------- | -------------: | ------------------: |
| Initial dashboard         |         1436.9 |              1624.7 |
| System view               |          117.3 |               109.4 |
| Finding                   |           56.0 |               119.4 |
| Detailed graph            |          867.6 |               683.7 |
| Node search               |           53.0 |               114.7 |
| Large graph               |          750.5 |              1020.0 |
| Large grid switch         |          137.2 |               298.8 |
| Large expansion           |           93.7 |               216.5 |

These are single browser-suite samples during concurrent checks. Retain lazy graph loading and bounded lists. No percentile or speedup claim. Large finding list, progress announcement frequency and snapshot switching need dedicated latency trials.

## AI and editor

Windows ran `node tools/verify-demo-browser.mjs --live-llama` against the installed Meta-Llama-3.1-8B-Instruct Q4_K_S GGUF via local llama.cpp. The first run timed out waiting for the graph after inference. A complete repeat passed, including synthetic runtime interpretation, 11 matched static answers (8.22–29.80 seconds), two expected abstentions and the rescan and monitoring steps. One abstention had no tool or model metrics. The application routed read-only tools. These checks do not establish autonomous selection or general accuracy. No model download or paid request.

Run `python tools/package-extension.py` then `node tools/verify-editor-journey.mjs` with the standard user installation of VS Code on Windows and port 4318 free. A private VSIX installed in an isolated profile. The two-folder journey dismissed and approved scan consent separately, authenticated, returned two located findings, opened source evidence, displayed affected governance information and exercised the unavailable-model response. The development host check in tools/verify-vscode.cjs independently registered six commands in VS Code 1.151.1, published two Problems, rejected stale evidence and executed Disconnect. No trust prompt appeared. Restricted mode, active-job cancellation in the editor, external browser launch, successful interactive editor inference and deactivation during a job are outstanding.

## Accessibility and evidence

Reviewed selected [WCAG 2.2](https://www.w3.org/TR/WCAG22/) criteria for keyboard operation, focus, names, reflow, contrast and status messages. Keyboard activation and visible focus on evidence passed. Browser tests used named controls and reduced motion and checked page width at 390 and 1440 px. Calculated text contrast on light and dark panels was 14.90 and 14.59 to one, with muted text 6.16 and 8.96. These are token samples only. Narrow navigation scrolls horizontally and a long native snapshot option can clip its trailing status, which is also shown separately. Native dialog focus, full keyboard journeys, assistive technology, zoom and complete contrast audits remain open. No conformance claim.

[Before](../assets/product/before/overview.png) · [Overview](../assets/product/after/overview.png) · [Small viewport](../assets/product/after/small.png) · [Dark](../assets/product/after/dark.png) · [Architecture](../assets/product/after/architecture.png) · [Evidence](../assets/product/after/evidence.png) · [Synthetic trace](../assets/product/after/runtime-evidence.png) · [Live investigation](../assets/product/after/investigation-live.png) · [Plan based on static evidence](../assets/product/after/fix-plan-live.png)

## Acceptance

Keep M15 open for the editor and accessibility checks above, explicit browser scenarios for empty and unsupported projects, cancellation, failure and expired sessions, independent performance trials and owner review of ADR 0022. Static and runtime evidence have separate views. Editor handoff is manual. Policy and security settings remain operator-controlled. No hosted result for this working tree was available at checkpoint creation. The previously reported hosted revision is 2ff5fee. Prioritize containment and recovery in M16.
