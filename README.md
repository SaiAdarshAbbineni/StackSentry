# StackSentry

StackSentry is an open-source architecture intelligence and diagnostic platform under development. It aims to help engineers understand how the parts of an application fit together and trace architectural findings back to repository evidence.

## Problem

A source file can show what one component does. Cross-component problems often require following relationships across files, packages, and configuration. Engineers need a way to see those relationships and verify the evidence behind a finding.

## Intended capabilities

StackSentry aims to discover repository structure, parse JavaScript and TypeScript, extract relationships into an architecture graph, and report cross-component inconsistencies with supporting evidence. The CLI is proposed as the first interface. Visualization, AI reasoning, runtime intelligence, and controlled remediation are longer-term plans.

## Preliminary architecture

StackSentry will operate locally as a modular monolith in a pnpm monorepo. TypeScript is the proposed primary implementation language. Discovery, static analysis, graph construction, and diagnostics will have explicit module boundaries. Deterministic diagnostics precede AI reasoning. Analysis treats repository contents as untrusted data and requires authorization before executing analyzed repository code.

## Development status

The repository has a TypeScript workspace foundation. All product capabilities are planned. See the [project status](docs/engineering/project-status.md), [product scope](docs/specifications/product-scope.md), [architecture overview](docs/architecture/overview.md), and [development workflow](docs/engineering/development-workflow.md).

License selection is pending.
