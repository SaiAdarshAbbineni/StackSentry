# ADR 0001. TypeScript workspace and module boundaries

**Accepted by owner on 2026-12-24, within the documented scope.**

## Context

SS-005 needs a reproducible foundation for a local Node.js CLI and shared core. The CLI must consume an explicit core contract. The workspace needs to support the verified Windows toolchain.

## Proposal

Use private pnpm workspaces at `apps/cli` and `packages/core`, with the CLI depending on core through `workspace:*`. Pin pnpm 12.26.0 and TypeScript 5.9.3 and retain the lockfile. Declare Node.js support from 22.16.0 up to, but excluding, 23.

Use native ESM in both packages with TypeScript's `NodeNext` resolution and an explicit ES2022 target. Compile each workspace with `tsc`. Core exposes its compiled entry point and public declarations through package exports. pnpm builds core before the CLI. Root typecheck emits only core declarations before checking the CLI without emitting files.

## Options considered

CommonJS would also run on Node.js 22. ESM uses native import and export syntax and aligns TypeScript resolution with Node's ESM loader. Bundling would require an additional tool. TypeScript project references could manage a larger compilation graph, while two packages can currently use pnpm's build ordering and an explicit typecheck sequence.

## Consequences

Relative ESM imports need explicit runtime extensions such as `.js` in TypeScript source. The CLI requires built core JavaScript at runtime and core declarations at typecheck time. Typecheck writes declarations into core's ignored `dist` directory. Revisit the explicit typecheck sequence if the dependency graph expands. Windows with Node.js 22.16.0 is the initial verification environment.
