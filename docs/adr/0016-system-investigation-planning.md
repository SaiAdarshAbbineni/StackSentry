# ADR 0016. System-scoped investigation and fix planning

**Accepted by owner on 2026-12-24, within the documented scope.**

Use the existing authorized scan and model lifecycle for system investigations. The local model can request bounded architecture counts, service ports and communication relations using the existing three-tool budget. Project only fixed types, numeric observations and opaque handles into model context. Render validated source locations locally. Job polling exposes completed tool activity while an investigation runs.

For supported system findings, build a fix plan from the rule contract and its validated evidence. The model can explain observations, hypothesize causes and discuss alternatives. Citation validation establishes provenance and scope. It cannot determine whether every sentence is entailed by its citation. Plans require review and do not execute.

Hosted analysis continues to use a single approved prompt. A hosted tool request ends the investigation without following up. Provider connection checks request configured model metadata only and do not send a question, repository data or a chat completion.

## Patch preview boundary

Historical snapshots carry evidence coordinates and supported observations. They lack a scan-time source digest tied to an authorized patch target. Withhold unified diffs on these snapshots.

A future preview mechanism should record a digest at scan time for eligible files. An explicit operator action should authorize one inventoried file and edit type in a chosen snapshot. The server should revalidate the repository, resolve the evidence to a repository-relative file through the existing bounded reader and match the current digest. Generate the diff locally against the verified bytes, reject ambiguous or unsupported edits, show the target and digest and expire the preview if the file changes. Do not grant the model arbitrary path or source access.
