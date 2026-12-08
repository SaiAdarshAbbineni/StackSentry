# Local platform architecture

## Components and workspace dependencies

```mermaid
flowchart LR
    CLI --> Core
    Operator --> API["Fastify on 127.0.0.1"]
    API --> Jobs["FIFO scan scheduler"]
    API --> Storage["SQLite storage"]
    API --> Graph["Graph queries"]
    Jobs --> Storage
    Jobs --> Worker["Bounded worker threads"]
    Worker --> Core["Core intelligence pipeline"]
    Core --> Target["Read-only repository"]
    Storage --> Local["Local application database"]
    Dashboard["React dashboard"] -->|authenticated same-origin HTTP| API
```

CLI continues to use core directly. The server depends on jobs, storage, and graph. Jobs depends on storage and core. Storage has no workspace dependency. Core has no dependency on the serving stack.

## Database and execution

```mermaid
erDiagram
    REPOSITORIES ||--o{ SCANS : owns
    SCANS ||--o{ SCAN_ATTEMPTS : records
    SCANS ||--o| SCAN_SNAPSHOTS : stores
```

The migration ledger is independent. Graph nodes, edges, findings, and evidence are stored together as a versioned bounded snapshot. Deleting a repository registration cascades through its stored history. Target files are outside that database relationship.

```mermaid
stateDiagram-v2
    [*] --> QUEUED
    QUEUED --> RUNNING
    QUEUED --> CANCELLED
    RUNNING --> COMPLETED
    RUNNING --> PARTIAL
    RUNNING --> FAILED
    RUNNING --> CANCELLED
    RUNNING --> INTERRUPTED
```

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant Jobs
    participant Worker
    participant DB as SQLite
    Client->>API: POST scan with bearer token
    API->>Jobs: Validate registration and submit
    Jobs->>DB: Insert queued job
    Jobs->>DB: Claim FIFO and create attempt
    Jobs->>Worker: Run core
    API-->>Client: HTTP 202 and scan ID
    Client->>API: Open authenticated event stream
    API-->>Client: Send current durable state
    Worker-->>Jobs: Stage progress
    Jobs-->>API: Sanitized event
    API-->>Client: Stream stage event
    Worker-->>Jobs: Projected result, slot returns to idle
    Jobs->>DB: Commit snapshot, job state, and attempt together
    API-->>Client: Terminal event and close
    Client->>API: Retrieve historical report
```

The coordinator holds a single-writer lease in a companion SQLite file. The worker never opens storage. The API reuses validated graph adjacency logic for query results. [Threat model](../security/local-platform-threat-model.md) · [Storage design](../specifications/persistence.md) · [Queue design](../specifications/scan-jobs.md) · [API contract](../specifications/local-api.md)

## Persistence transaction

```mermaid
flowchart TD
    Result["Validate projected result and byte budget"] --> Begin["Begin immediate transaction"]
    Begin --> Snapshot["Insert snapshot when available"]
    Snapshot --> State["Update terminal job and attempt"]
    State --> Commit["Commit and publish terminal event"]
    Begin -->|SQLite failure| Rollback["Roll back partial writes"]
    Snapshot -->|SQLite failure| Rollback
    State -->|SQLite failure| Rollback
```

A result becomes visible when its transaction commits. The terminal event tells the browser to invalidate its cached status and request the persisted data. On reconnect, the event stream starts with the current stored status.

## Browser and trust boundaries

The server serves the compiled Vite assets from an application-owned directory. React owns transient UI state, TanStack Query owns remote data and invalidation, and Cytoscape owns graph layout and canvas events for the current bounded view. The graph view loads on demand. The dashboard uses the same authenticated HTTP endpoints and fetch-based event stream as other clients. [Dashboard specification](../specifications/dashboard.md)

The API authenticates the browser and authorizes canonical repository roots. Workers read target data through core and return a bounded projection. The coordinator owns the database. Paths, labels, and source locations cross into the browser solely as data rendered by React.
