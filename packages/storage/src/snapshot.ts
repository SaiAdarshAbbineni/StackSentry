import { StorageError } from "./types.js";
import type { ScanSnapshot } from "./types.js";

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function ids(items: unknown, limit: number): Set<string> | null {
  if (!Array.isArray(items) || items.length > limit) return null;
  const result = new Set<string>();
  for (const item of items as unknown[]) {
    if (
      !object(item) ||
      typeof item.id !== "string" ||
      !item.id ||
      result.has(item.id)
    )
      return null;
    result.add(item.id);
  }
  return result;
}

function references(value: unknown, targets: ReadonlySet<string>): boolean {
  return (
    Array.isArray(value) &&
    (value as unknown[]).every(
      (id) => typeof id === "string" && targets.has(id),
    )
  );
}

function isDeployment(
  value: unknown,
  entities: ReadonlySet<string>,
  evidence: ReadonlySet<string>,
): boolean {
  if (
    !object(value) ||
    typeof value.file !== "string" ||
    !["standalone", "incomplete", "unavailable"].some(
      (status) => status === value.status,
    ) ||
    !references(value.evidence, evidence) ||
    !Array.isArray(value.services) ||
    value.services.length > 64
  )
    return false;
  return (value.services as unknown[]).every(
    (service) =>
      object(service) &&
      typeof service.id === "string" &&
      entities.has(service.id) &&
      typeof service.name === "string" &&
      references(service.evidence, evidence) &&
      ["bridge", "host", "unknown"].some(
        (mode) => mode === service.networkMode,
      ) &&
      Array.isArray(service.networks) &&
      service.networks.length <= 64 &&
      (service.networks as unknown[]).every(
        (network) => typeof network === "string",
      ) &&
      (service.association === "explicit" || service.association === "potential"
        ? typeof service.module === "string" && entities.has(service.module)
        : service.module === undefined &&
          (service.association === "ambiguous" ||
            service.association === "unresolved")),
  );
}

function isSystem(value: unknown, graphEvidence: ReadonlySet<string>): boolean {
  if (
    !object(value) ||
    value.schemaVersion !== 1 ||
    !["completed", "partial", "cancelled"].some(
      (status) => status === value.status,
    ) ||
    !object(value.infrastructure)
  )
    return false;
  if (value.advanced !== undefined) {
    const a = value.advanced;
    if (
      !object(a) ||
      a.schemaVersion !== 1 ||
      typeof a.partial !== "boolean" ||
      !Array.isArray(a.rows) ||
      a.rows.length > 12000 ||
      !(a.rows as unknown[]).every(
        (r) =>
          object(r) &&
          Object.keys(r).length === 8 &&
          ["file", "label", "target", "reason"].every(
            (k) => typeof r[k] === "string" && r[k].length <= 4608,
          ) &&
          typeof r.kind === "string" &&
          [
            "module",
            "endpoint",
            "symbol",
            "metric",
            "adapter",
            "configuration",
            "database",
            "client",
            "policy",
          ].includes(r.kind) &&
          typeof r.state === "string" &&
          [
            "RESOLVED",
            "UNRESOLVED",
            "AMBIGUOUS",
            "UNSUPPORTED",
            "EXTERNAL",
          ].includes(r.state) &&
          [r.line, r.column].every(
            (n) => typeof n === "number" && Number.isSafeInteger(n) && n > 0,
          ),
      )
    )
      return false;
  }
  const entities = ids(value.entities, 12000);
  const locations = ids(value.sources, 16000);
  if (
    !entities ||
    !locations ||
    !ids(value.relationships, 16000) ||
    !ids(value.findings, 256)
  )
    return false;
  const evidence = new Set([...graphEvidence, ...locations]);
  if (
    value.deployment !== undefined &&
    !isDeployment(value.deployment, entities, evidence)
  )
    return false;
  return (
    (value.entities as unknown[]).every(
      (item) =>
        object(item) &&
        (item.parent === null ||
          (typeof item.parent === "string" && entities.has(item.parent))) &&
        references(item.evidence, evidence),
    ) &&
    (value.relationships as unknown[]).every(
      (item) =>
        object(item) &&
        typeof item.from === "string" &&
        typeof item.to === "string" &&
        entities.has(item.from) &&
        entities.has(item.to) &&
        references(item.evidence, evidence),
    ) &&
    (value.findings as unknown[]).every(
      (item) =>
        object(item) &&
        references(item.entities, entities) &&
        references(item.evidence, evidence),
    )
  );
}

export function isSnapshot(value: unknown): value is ScanSnapshot {
  if (!object(value) || value.schemaVersion !== 1 || !object(value.report))
    return false;
  const report = value.report;
  if (
    !["completed", "partial", "failed", "cancelled"].some(
      (status) => status === report.status,
    ) ||
    ["graph", "diagnostics", "evidence"].some((key) =>
      Object.hasOwn(report, key),
    )
  )
    return false;
  const evidence = ids(value.evidence, 250_000);
  if (!evidence || !ids(value.findings, 2000)) return false;
  if (value.system !== undefined && !isSystem(value.system, evidence))
    return false;
  const graph = value.graph;
  let nodes = new Set<string>();
  if (graph !== null) {
    if (!object(graph) || Object.hasOwn(graph, "evidence")) return false;
    const nodeIds = ids(graph.nodes, 100_000);
    if (!nodeIds || !ids(graph.edges, 250_000)) return false;
    nodes = nodeIds;
    for (const edge of graph.edges as unknown[]) {
      if (
        !object(edge) ||
        typeof edge.from !== "string" ||
        typeof edge.to !== "string" ||
        !nodes.has(edge.from) ||
        !nodes.has(edge.to) ||
        !references(edge.evidence, evidence)
      )
        return false;
    }
  }
  return (value.findings as unknown[]).every(
    (finding) =>
      object(finding) &&
      references(finding.entities, nodes) &&
      references(finding.evidence, evidence),
  );
}

export function encodeSnapshot(
  snapshot: ScanSnapshot,
  maxBytes: number,
): string {
  if (!isSnapshot(snapshot))
    throw new StorageError("INVALID", "Invalid scan snapshot.");
  let payload: string;
  try {
    payload = JSON.stringify(snapshot);
  } catch {
    throw new StorageError("INVALID", "Scan snapshot cannot be serialized.");
  }
  if (Buffer.byteLength(payload) > maxBytes)
    throw new StorageError("CAPACITY", "Scan snapshot exceeds the byte limit.");
  return payload;
}
