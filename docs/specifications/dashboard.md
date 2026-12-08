# Architecture dashboard

Serve the Vite production build from the same loopback origin as the API. The operator enters the local bearer token. Keep it in memory for the current page session. React renders repository strings as text. Use TanStack Query for server-owned history and report state, and component state for filters and selection. Hash-based navigation needs no server-side route fallback.

The working views are repository registration and removal, scan overview, architecture, dependency and impact investigation, diagnostics, historical scans, and settings. A selected repository scopes history. A selected historical scan keeps its own graph and evidence. Deleting registrations or scans requires confirmation and affects only application metadata. Starting a second active scan is rejected by the scheduler even if a browser submits twice.

Render only a bounded page of graph nodes and its internal edges. Cytoscape handles layout, selection and pan and zoom. Provide a keyboard-accessible node list, type and relationship filters, a legend, and a details pane. Neighbor and impact queries use the API graph engine. Display truncation explicitly. Filters initially apply to the current page.

Listen for authenticated stage events and reconcile with durable state after disconnects. Status labels distinguish queued, running, completed, partial, failed, cancelled, and interrupted. Partial snapshots keep available evidence. No synthetic data or inferred progress percentages appear by default.
