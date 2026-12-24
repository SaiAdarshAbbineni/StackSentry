# Native Windows registration checkpoint

[Run 48984921520](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/48984921520/job/150666063829) at 0719716 failed ten Windows tests during setup. The log reports “Repository path resolves through an alias.” Storage rejected registration before scheduler behavior could be tested. Ubuntu passed.

The temporary parent in both fixtures used realpathSync. Production compares native canonical paths. A Windows short path retained by the former can differ from the latter. The log establishes a mismatch but does not disclose the alias. Only the trusted temporary parent should be resolved before creating fixtures. Resolving a user-supplied repository first would bypass rejection of aliased inputs.

Inspect the isolated fixture change and rerun it from the repository root.

```powershell
git diff 0719716 2ff5fee -- packages/storage/test/storage.test.ts packages/jobs/test/scheduler.test.ts
git diff 2ff5fee -- packages/jobs/test/scheduler.test.ts
pnpm.cmd exec vitest run packages/storage/test/storage.test.ts packages/jobs/test/scheduler.test.ts
```

The first diff contains both native fixture changes and a real linked-parent rejection case (junction on Windows, symlink elsewhere). The second adds a restart check that opens the SQLite file again and inspects the root passed to the recovered worker. Existing authorization denial tests remain in place. No production path changes.

[Run 51303392516](https://github.com/SaiAdarshAbbineni/StackSentry/actions/runs/51303392516) at `2ff5feece8c86abc3ee1160d12d598603799c541` passed windows-2025 and ubuntu-24.04, including tests, build and all five compiled verifiers. This excludes the uncommitted restart check, browser workflows and live inference. No new hosted run was requested.
