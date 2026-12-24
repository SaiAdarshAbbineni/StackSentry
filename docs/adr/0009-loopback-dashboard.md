# ADR 0009. Same-origin local platform

**Accepted by owner on 2026-12-24, within the documented scope.**

Serve the production dashboard and Fastify API on an IPv4 loopback address. Require the exact local Host, reject foreign browser origins, and require an operator-provisioned bearer credential for repository, scan, and event access. Use an explicit repository-root allowlist and check it again when workers claim jobs, including jobs recovered after restart. The browser uses Fetch for authenticated SSE and reloads durable status after disconnects.

Bundle a React dashboard with Vite. TanStack Query handles server-owned data. Cytoscape renders one bounded graph page or neighborhood at a time. Hash-based routes and existing CSS avoid a routing or styling dependency. Load the graph bundle on demand.

A separate frontend origin requires explicit CORS and another serving process. Cookie-based authentication requires an additional CSRF design. Same-origin serving and a bearer token avoid those requirements at the cost of manually connecting the local session. SQLite and the token file remain private local application data.
