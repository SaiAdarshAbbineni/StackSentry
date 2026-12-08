# Platform walkthrough

## Where history lives

Start with [ScanStorage](../../packages/storage/src/index.ts). Calling `registerRepository` records a canonical path and returns the same registration on subsequent calls. The history belongs to the application database, while the path identifies a separate repository. The migration runner creates the tables and records its schema version within a transaction. The FIFO index lets the scheduler locate the oldest queued job without a full history sort.

`finishScan` writes the versioned snapshot and updates the job and attempt in one transaction. If a write fails, SQLite rolls back the full operation. Foreign keys remove owned records when a history entry is deliberately deleted. The [rollback test](../../packages/storage/test/storage.test.ts) injects a database trigger failure to verify that no half-written snapshot remains.

## Why the API can return early

[The Fastify server](../../apps/server/src/index.ts) validates request shape and checks host, origin, token, and repository authorization. The scan route calls `submit` and returns HTTP 202 with a durable ID. [ScanScheduler](../../packages/jobs/src/index.ts) claims the next job only when a worker slot is available. A worker runs the same core scan as CLI on its own event loop. It returns a [bounded projection](../../packages/jobs/src/projection.ts) with graph and finding evidence, while literal endpoint and configuration values remain outside storage.

When a user cancels, the scheduler changes a queued record immediately or sends a cancellation message to a running worker. Core checks its signal between safe operations. The coordinator can terminate an unresponsive worker after a grace interval and reconciles the persisted job after exit.

## How clients observe and investigate

[The SSE route](../../apps/server/src/events.ts) sends the current stored status when a client connects, then forwards stage and terminal events. Reconnection starts again from durable status. The graph route restores existing adjacency indexes and delegates impact traversal to the graph package. A finding's evidence IDs point to source locations or manifest declarations.

The [browser shell](../../apps/dashboard/src/main.tsx) uses TanStack Query for repository lists, scan history, and immutable snapshot reads. Route and selection state live in React. The [API client](../../apps/dashboard/src/api.ts) validates consumed response fields and subscribes to the authenticated event stream with Fetch. The [graph view](../../apps/dashboard/src/graph-view.tsx) hands its bounded visible graph to Cytoscape and destroys the instance on cleanup. It fetches dependency and impact data from the API rather than recreating the algorithms.

The [local API verifier](../../tools/verify-local-api.mjs) exercises a real worker scan and reopens history. The [browser verifier](../../tools/verify-dashboard.mjs) exercises the same-origin flow through the UI. Use the [startup instructions](development-workflow.md#run-the-local-platform) to run it on your own configured directory.
