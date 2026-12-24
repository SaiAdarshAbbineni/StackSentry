# Developer workflows v1

## Authorization and Git

Pass a local authorized checkout explicitly. Status reads the current branch, commit, shallow indicator and working-tree entries. Staged and unstaged changes are distinct. Untracked entries have question marks. Detached HEAD returns a null branch. Missing history, unborn repositories, unsupported paths, conflicted indexes, submodules in commit materialization, object alternates and linked worktrees can prevent review. Fetch missing history separately. StackSentry never fetches it.

Use a trusted local Git installation. The adapter constructs private metadata, resolves loose or packed branch references and copies an index only for working-tree status. It supplies fixed Git arguments without a shell and removes inherited Git settings. System and global configuration, credential prompts, lazy fetch, transports, hooks, fsmonitor, external diffs and textconv are excluded. Differences in repository-specific normalization, ignores or filters can affect working-tree results. The target Git store must be locally trustworthy against concurrent modification.

Range review accepts ordinary SHA-1 objects, at most 2,000 change entries and up to 5,000 regular input files per side, 2 MB per file and 32 MB total per side. Each Git process has a 30-second timeout and bounded output. Unsupported path characters, unsafe names and tree modes fail closed. Input directories are private temporary copies removed in a finally block. Abrupt termination can leave private files. Analysis has separate limits, including the 2,000-source cap.

## Review and CI

The [CLI](cli-contract.md) compares facts for modules, import, package, API, database, container, configuration and communication evidence. Summaries cap retained facts at 30,000 per side and change lists at 500 per direction. The truncated flag refers to lists. Coverage describes analysis and impact limits. Impact accepts at most 128 change seeds per side and 128 vertices per seed, a path length of 16 vertices and 10,000 shared edge visits per side. Paths start at the changed file and proceed to consumers. File-level dependencies include type-only edges. Service and model identifiers use opaque references. Affected packages under apps and packages are inferred from directory names.

Policies use [existing validated JSON](advanced-intelligence.md). Declare forbidden dependencies, layers, directions, service boundaries, cycles, required endpoints and configuration there. Thresholds apply to all eligible diagnostics. Suppressions and severity are evaluated independently on each fresh scan. Require protected review for configuration and scope changes. Do not interpret unobserved dynamic routes or omitted files as proven repairs.

## Local integration

The authenticated GET endpoint `/api/v1/scans/:id/review` optionally accepts a single file query parameter for module impact. Only the latest scan in an authorized canonical directory qualifies. The service caps results at 200 findings and signals partial coverage when clipped. Evidence includes at most eight locations per finding. The editor client enforces a four MB response cap, a 15-second request timeout and bounded job polling. Cancellation attempts to stop accepted jobs. A disconnected client cannot guarantee remote cancellation.

The [review example](../examples/architecture-review.yml) is an inactive reusable workflow template for public repositories. Set the analyzer commit to an approved SHA in trusted workflow code. Supply exact base and head from trusted event metadata, or dispatch manually. The analyzer is installed using its frozen lockfile. The target is fetched only as Git objects in the runner. Use no inherited secrets. Review files stay on the runner unless explicitly retained on manual dispatch. A failed gate fails the job. The sample has no comment, merge or code-scanning write permissions.

A proposed SARIF upload would send review.sarif plus the exact head SHA and ref to the target repository's code-scanning endpoint. Review the paths, permissions, support and data retention first. Only after owner authorization, use a separate trusted uploader with security-events write permission and a verified pinned action following [GitHub's SARIF instructions](https://docs.github.com/en/code-security/code-scanning/integrating-with-code-scanning/uploading-a-sarif-file-to-github). No upload job is enabled.
