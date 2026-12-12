# System architecture model

System schema 1 is an additive projection over the detailed graph. Use stable JSON-tuple identities for new observations and reuse original node IDs where they map directly. Parent links define a navigable hierarchy. Relationship identities use kind and endpoints. Aggregations retain bounded evidence references across constituent edges.

Begin with system, declared Compose services and deployments, packages, modules, declarations, endpoint observations, configuration references, and external dependencies. Infer application boundaries only from an explicit or strongly evidenced grouping, and label them accordingly. A library declaration does not establish a running process or datastore. Keep container networks and services scoped to their origin file unless verified composition semantics are available.

Evidence records carry source coordinates or detailed graph evidence references. A static observation establishes what the analyzed files declare. An inferred relationship describes supported resolution. Heuristic classification and runtime behavior require separate labels. Incomplete scans and resource truncation suppress absence-based claims.

### Implemented identity and confidence

| Item                   | Identity and scope                                                           |
| ---------------------- | ---------------------------------------------------------------------------- |
| Project system         | Fixed root `system` within each snapshot                                     |
| Detailed entity        | Existing detailed graph node ID and evidence references                      |
| Application            | Owning package ID, or module ID if no package owns the observed listener     |
| Deployment and service | Repository-relative configuration path and, for a service, its declared name |
| Dockerfile stage       | Repository-relative Dockerfile path and static alias or stage ordinal        |
| Relationship           | Kind and directed endpoints within the snapshot                              |

The emitted entity kinds are `SYSTEM`, `APPLICATION`, `DEPLOYMENT`, `SERVICE`, `CONTAINER_STAGE`, `PACKAGE`, `MODULE`, `SOURCE_FILE`, `DECLARATION`, `API_ENDPOINT`, `HTTP_CLIENT_REFERENCE`, `CONFIGURATION_REFERENCE`, and `EXTERNAL_DEPENDENCY`. The relationship kinds are `CONTAINS`, `DEPENDS_ON`, `BUILDS_FROM`, and `COMMUNICATES_WITH`. The model labels observations static, declared, or derived. Communication edges are explicitly potential and require distinct client, listener and route evidence. Container instances, datastores and effective networks remain outside the model.

Each location is scoped to the snapshot and carries a repository-relative filename, line, and column. Each aggregate edge reports its observed count and stores up to 12 distinct evidence references. The system field is optional in report and snapshot schema 1. Historical scans still support detailed views. The compare API withholds system removals and resolutions unless both projections are complete and use compatible schema versions.

The optional selected deployment records one file and its service entities. Associations are explicit, potential, ambiguous, or unresolved. `HOSTS` links an explicitly declared or potential service entry to a retained module ID. `COMMUNICATES_WITH` can also link services with a declared communication contract. Storage validates the new entities and evidence references while accepting snapshots without the optional field. A missing selected file, incomplete selected document, or unresolved configured binding prevents complete cross-snapshot system comparison.
