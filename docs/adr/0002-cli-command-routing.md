# ADR 0002. CLI command routing

**Accepted by owner on 2026-12-24, within the documented scope.**

## Context

StackSentry needs an executable interface with consistent help, validation, and process status handling. Scanning is still planned.

## Proposal

Use Commander 15.1.0 as a direct CLI runtime dependency. Keep a testable router that receives an argument array, version, and output writers. Use Commander exit overrides so parsing cannot terminate the caller. The executable reads the version from its own package manifest and sets the process exit code after routing. Keep the CLI-to-core dependency direction for future analysis commands.

## Options considered

Node's built-in `util.parseArgs` would avoid a dependency. StackSentry would need to supply subcommand routing, validation of positional argument counts, and help and version behavior. Commander supplies those conventions with one dependency and its own TypeScript declarations.

## Consequences

The CLI follows Commander's help and validation conventions and maps their outcomes to StackSentry's exit codes. The private workspace package exposes a compiled executable for local use. The scan command validates its argument and returns an unavailable status until core implements analysis.
