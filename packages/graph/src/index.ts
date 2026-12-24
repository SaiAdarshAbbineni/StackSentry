import { posix } from "node:path";
import { ArchitectureGraph } from "./graph.js";
import type {
  EdgeKind,
  GraphEdge,
  GraphEvidence,
  GraphInput,
  GraphNode,
  NodeKind,
} from "./types.js";
import type { SourceEvidence } from "@stacksentry/static-analysis";

export {
  ArchitectureGraph,
  breadthFirst,
  depthFirst,
  dependencyCycles,
  impact,
  shortestPath,
} from "./graph.js";
export type * from "./types.js";

export function graphId(
  kind: NodeKind,
  ...identity: (string | number)[]
): string {
  return JSON.stringify([kind, ...identity]);
}

export function sourceEvidenceId(source: SourceEvidence): string {
  return JSON.stringify([
    "source",
    source.category,
    source.file,
    source.start.line,
    source.start.column,
    source.end.line,
    source.end.column,
  ]);
}

function sourceEvidence(source: SourceEvidence): GraphEvidence {
  return { id: sourceEvidenceId(source), kind: "source", source };
}

function cap(value: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > max)
    throw new RangeError("Invalid graph resource limit.");
  return value;
}

export function buildArchitectureGraph(input: GraphInput): ArchitectureGraph {
  const maxNodes = cap(input.maxNodes ?? 100_000, 100_000);
  const maxEdges = cap(input.maxEdges ?? 250_000, 250_000);
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, { edge: GraphEdge; evidence: Set<string> }>();
  const evidence = new Map<string, GraphEvidence>();
  const packages = new Map(input.packages.map((pkg) => [pkg.scope, pkg]));
  const named = new Map<string, string | null>();
  const modulePaths = new Set(input.analysis.modules.map(({ path }) => path));
  let limited = false;
  function node(
    kind: NodeKind,
    id: string,
    properties: GraphNode["properties"],
  ): void {
    if (nodes.has(id)) return;
    if (nodes.size >= maxNodes) {
      limited = true;
      return;
    }
    nodes.set(id, { id, kind, properties });
  }
  function edge(
    kind: EdgeKind,
    from: string,
    to: string,
    basis: GraphEdge["basis"],
    entry?: GraphEvidence,
    typeOnly = false,
  ): void {
    if (!nodes.has(from) || !nodes.has(to)) return;
    const id = JSON.stringify([kind, from, to, typeOnly]);
    let item = edges.get(id);
    if (!item) {
      if (edges.size >= maxEdges) {
        limited = true;
        return;
      }
      item = {
        edge: { id, kind, from, to, basis, typeOnly, evidence: [] },
        evidence: new Set(),
      };
      edges.set(id, item);
    }
    if (entry) {
      evidence.set(entry.id, entry);
      item.evidence.add(entry.id);
    }
  }
  function moduleNode(path: string): string {
    const kind = modulePaths.has(path) ? "MODULE" : "SOURCE_FILE";
    const id = graphId(kind, path);
    node(kind, id, { label: path, path });
    return id;
  }
  const repository = graphId("REPOSITORY");
  node("REPOSITORY", repository, { label: "." });

  const cancelled = () =>
    input.signal?.aborted ||
    input.status === "cancelled" ||
    input.analysis.status === "cancelled";
  for (const scope of [...packages.keys()].sort()) {
    if (cancelled() || limited) break;
    const pkg = packages.get(scope);
    if (!pkg) continue;
    const id = graphId("PACKAGE", scope);
    node("PACKAGE", id, {
      label: pkg.name ?? scope,
      path: pkg.manifest,
      scope,
    });
    edge("CONTAINS", repository, id, "structural");
    if (pkg.name) named.set(pkg.name, named.has(pkg.name) ? null : scope);
  }
  for (const scope of [...packages.keys()].sort()) {
    if (cancelled() || limited) break;
    const pkg = packages.get(scope);
    if (!pkg) continue;
    for (const section of ["dependencies", "devDependencies"] as const) {
      for (const dependency of [...pkg[section]].sort()) {
        if (cancelled() || limited) break;
        const target = named.get(dependency);
        if (target === null) continue;
        const to =
          target === undefined
            ? graphId("EXTERNAL_DEPENDENCY", dependency)
            : graphId("PACKAGE", target);
        if (target === undefined)
          node("EXTERNAL_DEPENDENCY", to, { label: dependency });
        edge("DEPENDS_ON", graphId("PACKAGE", scope), to, "observed", {
          id: JSON.stringify(["manifest", pkg.manifest, section, dependency]),
          kind: "manifest",
          manifest: pkg.manifest,
          dependency,
          section,
        });
      }
    }
  }
  for (const module of [...input.analysis.modules].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  )) {
    if (cancelled() || limited) break;
    const from = moduleNode(module.path);
    let scope = posix.dirname(module.path);
    while (scope !== "." && !packages.has(scope)) scope = posix.dirname(scope);
    edge(
      "CONTAINS",
      packages.has(scope) ? graphId("PACKAGE", scope) : repository,
      from,
      "structural",
    );
    for (const reference of module.imports) {
      if (limited || cancelled()) break;
      let to: string;
      if (reference.resolution.status === "RESOLVED") {
        if (
          reference.resolution.method === "workspace-package" &&
          reference.resolution.target
        )
          edge(
            reference.kind === "re-export" ? "RE_EXPORTS" : "IMPORTS",
            from,
            graphId("PACKAGE", reference.resolution.scope),
            "inferred",
            sourceEvidence(reference.evidence),
            reference.typeOnly,
          );
        to =
          "target" in reference.resolution
            ? moduleNode(reference.resolution.target)
            : graphId("PACKAGE", reference.resolution.scope);
      } else if (
        (reference.resolution.status === "EXTERNAL" ||
          reference.resolution.status === "BUILTIN") &&
        reference.specifier
      ) {
        to = graphId("EXTERNAL_DEPENDENCY", reference.specifier);
        node("EXTERNAL_DEPENDENCY", to, {
          label: reference.specifier,
          type: reference.resolution.status,
        });
      } else continue;
      edge(
        reference.kind === "re-export" ? "RE_EXPORTS" : "IMPORTS",
        from,
        to,
        "inferred",
        sourceEvidence(reference.evidence),
        reference.typeOnly,
      );
    }
    for (const declaration of module.declarations) {
      if (limited || cancelled()) break;
      const proof = sourceEvidence(declaration.evidence);
      const id = graphId("DECLARATION", proof.id, declaration.name);
      node("DECLARATION", id, {
        label: declaration.name,
        path: module.path,
        type: declaration.kind,
      });
      edge("DECLARES", from, id, "observed", proof);
    }
    for (const server of module.server) {
      if (limited || cancelled()) break;
      if (server.kind !== "route" || !server.path || !server.method) continue;
      const proof = sourceEvidence(server.evidence);
      const id = graphId("API_ENDPOINT", proof.id);
      node("API_ENDPOINT", id, {
        label: server.path,
        path: module.path,
        method: server.method,
      });
      edge("DEFINES_ENDPOINT", from, id, "observed", proof);
    }
    for (const client of module.clients) {
      if (limited || cancelled()) break;
      const proof = sourceEvidence(client.evidence);
      const id = graphId("HTTP_CLIENT_REFERENCE", proof.id);
      node("HTTP_CLIENT_REFERENCE", id, {
        label: client.path,
        path: module.path,
        ...(client.method ? { method: client.method } : {}),
      });
      edge("REFERENCES_ENDPOINT", from, id, "observed", proof);
    }
    for (const config of module.configuration) {
      if (limited || cancelled()) break;
      const proof = sourceEvidence(config.evidence);
      const label =
        config.kind === "environment"
          ? config.name
          : config.kind === "listen-port"
            ? String(config.port)
            : config.kind === "listen-unresolved"
              ? "Unresolved listener"
              : config.origin;
      const id = graphId("CONFIGURATION_REFERENCE", proof.id);
      node("CONFIGURATION_REFERENCE", id, {
        label,
        path: module.path,
        type: config.kind,
      });
      edge("REFERENCES_CONFIGURATION", from, id, "observed", proof);
    }
  }
  return new ArchitectureGraph({
    schemaVersion: 1,
    status: cancelled()
      ? "cancelled"
      : limited ||
          input.status === "partial" ||
          input.analysis.status === "partial"
        ? "partial"
        : "completed",
    nodes: [...nodes.values()],
    edges: [...edges.values()].map(({ edge, evidence }) => ({
      ...edge,
      evidence: [...evidence].sort(),
    })),
    evidence: [...evidence.values()],
    warnings: limited ? ["GRAPH_LIMIT"] : [],
  });
}
