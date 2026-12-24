# M10 and M11 pre-remediation checkpoint

[Run 51303392516](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/51303392516) reported successful windows-2025 and ubuntu-24.04 jobs for 2ff5feece8c86abc3ee1160d12d598603799c541. That SHA predates the local work. Use `gh run view 51303392516` for the hosted record.

Before remediation changes, a separate Windows copy including untracked source passed frozen install, build, typecheck, ESLint, formatting, 148 Vitest cases and coverage (65.14% statements, 59.81% branches, 50.16% functions, 67.20% lines). The five compiled intelligence, platform, local API, deployment and system verifiers passed, as did the browser workflow, offline investigation demo, three evaluator tests and runtime benchmark.

Preserve the pre-existing changes. Review the private runtime package, workspace configuration, lockfile, storage migration, investigation changes and dashboard together. Keep the later v4 migration with its runtime projection and remediation readers. Use selective staging for shared files and test each staged snapshot separately. Do not publish until the owner approves the changes, new hosted jobs pass for the exact revision and the residual model, retention and filesystem risks have been reviewed. No hosted result covers this working tree.

[Subsequent execution and remaining gates](remediation-execution.md)
