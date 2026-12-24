# Dashboard and developer experience

React presents the existing service, snapshot and job contracts. See [ADR 0022](../adr/0022-dashboard-review.md) for proposed integration decisions and [ADR 0021](../adr/0021-developer-workflows.md) for approved local review.

## State and navigation

Only a known view name enters the page fragment. The current history entry can retain repository and scan UUIDs. Reconnection after a reload requires a token and rechecks the repository and snapshot association. A copied link opens a view without granting access. The theme follows the operating system until explicitly overridden. Local storage holds the theme choice. The React query cache and bearer live in memory.

The shell groups navigation by task and retains repository, snapshot and job state across views. Repositories owns registration and monitoring. Overview distinguishes source totals from system warnings. Diagnostics filters bounded system pages by text, level, certainty and policy. Counts reflect matching findings. Source diagnostics and observation sessions remain separate. Static evidence cannot establish that a request actually failed.

## Reading evidence

The initial system view represents applications and components. Detailed graph loads on demand with bounded pages, edge filters, focus, expansion and alternate list navigation. APIs and data exposes extracted observations. Runtime shows directed observations scoped to a consented session. Unmapped or unseen calls remain uncertain. Comparison shows possible impact. These views share context without pretending all observations form a complete graph.

Evidence is requested on selection. E numbers refer to the displayed list only. Historical paths are references. Opening current files requires separate local editor checks. AI results retain provider attribution, citations, activity and cancellation. Only the isolated remediation flow can apply a supported change with explicit approval. See [security assumptions](../security/local-platform-threat-model.md).

## Presentation

The existing stylesheet handles component layout. experience.css centralizes typography, spacing, control and surface colors, severity, uncertainty, focus and theme overrides. Native controls keep keyboard behavior. The skip link moves focus to the main region. Badges use text, progress uses status announcements and errors use alerts. The small viewport uses horizontally scrollable navigation. Long reports scroll within a focusable preview. Pagination limits visible work before considering virtualization.
