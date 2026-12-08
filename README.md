# StackSentry

StackSentry is an open-source architecture intelligence and diagnostic platform under development. It aims to help engineers understand how the parts of an application fit together and trace architectural findings back to repository evidence.

## Problem

A source file can show what one component does. Cross-component problems often require following relationships across files, packages, and configuration. Engineers need a way to see those relationships and verify the evidence behind a finding.

## Intended capabilities

StackSentry aims to discover repository structure, parse JavaScript and TypeScript, extract relationships into an architecture graph, and report cross-component inconsistencies with supporting evidence. The CLI is proposed as the first interface. Visualization, AI reasoning, runtime intelligence, and controlled remediation are longer-term plans.

## Preliminary architecture

StackSentry will operate locally as a modular monolith in a pnpm monorepo. TypeScript is the proposed primary implementation language. Discovery, static analysis, graph construction, and diagnostics will have explicit module boundaries. Deterministic diagnostics precede AI reasoning. Analysis treats repository contents as untrusted data and requires authorization before executing analyzed repository code.

## Development status

The local platform stores scan history in SQLite, runs scans in workers, and exposes a loopback API and architecture dashboard. Build and start it using the [local startup instructions](docs/engineering/development-workflow.md#run-the-local-platform).

The dashboard can run optional, evidence-scoped model investigations. The investigation view requires an explicitly configured provider and offers disclosure review before sending data to a hosted provider. See the [model setup](docs/engineering/development-workflow.md#optional-model-investigations).

The dashboard supports full and incremental scans, opt-in repository monitoring, and same-repository snapshot comparison. Local model investigations can request bounded read-only tools and accept follow-up questions tied to the original scan. [Monitoring walkthrough](docs/engineering/monitoring-and-comparison-walkthrough.md)

The CLI discovers and profiles repositories, extracts JavaScript and TypeScript source evidence, builds a dependency graph, and reports deterministic findings. Run `pnpm cli scan .` for a summary, `pnpm cli scan . --format json` for the full report, or `pnpm cli graph .` and `pnpm cli diagnose .` for focused results. See the [analysis pipeline](docs/architecture/analysis-pipeline.md), [project status](docs/engineering/project-status.md), and [development workflow](docs/engineering/development-workflow.md).

License selection is pending.
