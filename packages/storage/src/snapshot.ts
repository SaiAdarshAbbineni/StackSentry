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
