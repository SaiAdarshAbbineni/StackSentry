# CLI contract v1

Run the compiled bin with Node 22 after a workspace build. The repository argument grants read access for the command. Use a trusted shell, Git installation, executable search path and temporary directory. Use the new export commands for sharing. The older full JSON outputs can include roots and literal source observations.

| Command                                | Meaning                                                                                         |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `scan DIR [--redacted]`                | Existing profile and pipeline summary. Legacy --json and --format json remain local interfaces. |
| `diagnose DIR [--fail-on-policy]`      | Existing diagnostics and optional legacy package gate                                           |
| `graph DIR [--format json]`            | Detailed graph                                                                                  |
| `status DIR [--base SHA --head SHA]`   | JSON Git provenance and NUL-parsed change records                                               |
| `diff DIR --base SHA [--head SHA]`     | Two committed scans and impact paths                                                            |
| `impact DIR [--file relative/path.ts]` | File impact or dirty Git seeds against the current working tree                                 |
| `export DIR`                           | Redacted review, optionally for a range                                                         |
| `policy check DIR`                     | Strict deterministic threshold gate, optionally for a range                                     |
| `doctor`                               | Runtime version and presence of service environment settings only                               |
| `serve`                                | Launch the prebuilt server with its existing environment and authorization requirements         |

Review commands (diff, impact, export, policy check) accept --base, --head, --file, --format text/json/markdown/sarif, --quiet, --strict and --severity info/warning/error. A head requires a base and defaults to HEAD. Revisions are HEAD or 40 lowercase hexadecimal digits. File selects an impact seed only. Quiet suppresses the report. Stderr carries errors and coverage warnings. Interrupts propagate cancellation.

- 0 indicates a successful request. Advisory output can contain findings or explicitly partial coverage.
- 1 indicates operational failure, cancellation, a strict coverage failure or a failed policy threshold. Legacy scan, diagnose and graph retain their previous incomplete-scan behavior.
- 2 indicates invalid usage. Verify the exit code and report presence before processing redirected output.

The default gate fails on warning and error. Without a baseline all current findings count. With a baseline, newly introduced, uncertain or newly threshold-crossing findings count. Existing debt and evidence-only changes that stay on the same side of the threshold are reported. Policy check always rejects partial coverage. Changing stacksentry.config.json or .gitignore in the comparison requires independent review and produces partial coverage. The trusted caller owns the threshold. Existing scoped governance supports documented suppressions with reasons and optional inclusive UTC expiry. No AI input affects the decision.

[Review JSON Schema](review-v1.schema.json) covers review results. Status v1 contains repository digest, branch or null, commit, shallow, optional base/head and entries with file, optional previous and staged/unstaged codes. In a committed range the unstaged field carries the tree change code including rename similarity. Doctor v1 contains node, supported and serviceConfigured. Version these independently of legacy scan output.

[SARIF 2.1.0](https://docs.oasis-open.org/sarif/sarif/v2.1.0/os/sarif-v2.1.0-os.html) contains one run. The driver defines active rule IDs. Findings map to note, warning or error and use percent-encoded relative artifact URIs with one-based regions. Certainty and change state are result properties. Coverage is a run property. Historical removals are available in JSON and Markdown. The [SARIF JSON schema](https://json.schemastore.org/sarif-2.1.0.json) validates structure. It cannot validate the underlying finding.
