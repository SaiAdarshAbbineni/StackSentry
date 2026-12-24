# Product scope

The local platform provides persistent scan history, asynchronous execution, and browser-based investigation of stored architecture, diagnostics, and potential impact. It uses the same core analysis as the standalone CLI.

StackSentry aims to help engineers understand application structure and investigate cross-component inconsistencies with evidence they can inspect in the source repository.

## Proposed initial scope

- Analyze local JavaScript and TypeScript repositories through static inspection.
- Discover repository structure and extract supported source relationships into an architecture graph.
- Evaluate deterministic rules and report evidence-backed findings. Represent unresolved relationships explicitly where they affect a finding.
- Present results through a proposed local CLI. Define the initial rule set and supported repository layouts before implementation.

## Longer-term scope

The optional investigation view interprets evidence from one stored scan with a configured model and supports bounded follow-up questions. Workers can reuse per-file source observations while rebuilding resolution, graph, and findings. The dashboard can opt into local directory monitoring and compare compatible stored snapshots. Runtime trace import and isolated Compose remediation require explicit consent. Neither executes target code. See the [approved v1 scope](../engineering/v1-release-scope.md).

## Operating constraints

The product is local-first and uses a modular monolith with explicit module boundaries in a pnpm monorepo. TypeScript is the proposed primary language. Initial work excludes required cloud services, independently deployed analysis services, AI reasoning, runtime instrumentation, and automated remediation. Treat all analyzed repository contents as untrusted data.

The CLI supports repository profiling, bounded JavaScript and TypeScript analysis, an in-memory relationship graph, and deterministic findings. Findings describe observed static evidence and its limitations. See the [analysis pipeline](../architecture/analysis-pipeline.md) and [project status](../engineering/project-status.md) for supported behavior.
