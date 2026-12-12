import { isDeepStrictEqual } from "node:util";
import { systemValue } from "./system-view.js";
import type { ScanSnapshot } from "@stacksentry/storage";

type Item = Record<string, unknown> & { id: string };
type Change = "added" | "removed" | "changed";

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? (value as unknown[]).filter(
        (item): item is string => typeof item === "string",
      )
    : [];
}

function describe(item: Item) {
  const props = item.properties;
  const propertyLabel =
    props && typeof props === "object" && "label" in props
      ? props.label
      : undefined;
  const label = [propertyLabel, item.title, item.kind].find(
    (entry) => typeof entry === "string",
  );
  return {
    id: item.id,
    label:
      typeof label === "string" ? label.slice(0, 240) : "Architecture item",
    nodes: [item.from, item.to, ...stringList(item.entities)]
      .filter((item): item is string => typeof item === "string")
      .slice(0, 8),
    evidence: stringList(item.evidence).slice(0, 8),
  };
}

type Detail = ReturnType<typeof describe>;

function compareItems(
  before: readonly Item[],
  after: readonly Item[],
  offset: number,
  limit: number,
  identity = (item: Item) => item.id,
) {
  const keyed = (items: readonly Item[]) =>
    items.map((item) => ({ item, key: identity(item) }));
  const oldKeys = keyed(before);
  const newKeys = keyed(after);
  const ambiguous = new Set<string>();
  for (const side of [oldKeys, newKeys]) {
    const counts = new Map<string, number>();
    for (const { key } of side) {
      if (counts.has(key)) ambiguous.add(key);
      counts.set(key, 1);
    }
  }
  const identify = (items: typeof oldKeys) => {
    return new Map(
      items.map(({ item, key }) => {
        return [
          ambiguous.has(key)
            ? JSON.stringify(["literal", item.id])
            : JSON.stringify(["semantic", key]),
          item,
        ];
      }),
    );
  };
  const left = identify(oldKeys);
  const right = identify(newKeys);
  const counts = { added: 0, removed: 0, changed: 0 };
  const items: { change: Change; before?: Detail; after?: Detail }[] = [];
  let position = 0;
  for (const id of [...new Set([...left.keys(), ...right.keys()])].sort()) {
    const previous = left.get(id);
    const current = right.get(id);
    const change = !previous
      ? "added"
      : !current
        ? "removed"
        : !isDeepStrictEqual(previous, current)
          ? "changed"
          : null;
    if (!change) continue;
    counts[change]++;
    if (position++ < offset || items.length === limit) continue;
    items.push({
      change,
      ...(previous ? { before: describe(previous) } : {}),
      ...(current ? { after: describe(current) } : {}),
    });
  }
  return { counts, total: position, items };
}

export function compareSnapshots(
  left: ScanSnapshot | null,
  right: ScanSnapshot | null,
  offset: number,
  limit: number,
) {
  if (!left || !right)
    return {
      status: "incomplete",
      reason: "A stored result is unavailable.",
    } as const;
  if (
    left.schemaVersion !== 1 ||
    right.schemaVersion !== 1 ||
    (left.graph && left.graph.schemaVersion !== 1) ||
    (right.graph && right.graph.schemaVersion !== 1)
  )
    return {
      status: "incompatible",
      reason: "Snapshot or graph schemas differ.",
    } as const;
  if (
    left.report.status !== "completed" ||
    right.report.status !== "completed" ||
    !left.graph ||
    !right.graph ||
    left.graph.status !== "completed" ||
    right.graph.status !== "completed"
  )
    return {
      status: "incomplete",
      reason:
        "Both scans need complete architecture results. Missing evidence may hide changes.",
    } as const;
  const findings = (item: Item) =>
    JSON.stringify([
      item.ruleId,
      item.ruleVersion,
      stringList(item.entities).sort(),
    ]);
  const relationship = (item: Item) =>
    JSON.stringify([item.kind, item.from, item.to]);
  const packages = (graph: NonNullable<ScanSnapshot["graph"]>) => {
    const links = new Map<string, string[]>();
    for (const edge of graph.edges) {
      if (edge.kind !== "DEPENDS_ON") continue;
      const entries = links.get(edge.from) ?? [];
      entries.push(JSON.stringify([edge.to, edge.typeOnly, edge.basis]));
      links.set(edge.from, entries);
    }
    return graph.nodes
      .filter((item) => item.kind === "PACKAGE")
      .map((item) => ({
        ...item,
        declaredRelationships: links.get(item.id)?.sort() ?? [],
      }));
  };
  const groups = {
    nodes: compareItems(left.graph.nodes, right.graph.nodes, offset, limit),
    relationships: compareItems(
      left.graph.edges,
      right.graph.edges,
      offset,
      limit,
      relationship,
    ),
    findings: compareItems(
      left.findings,
      right.findings,
      offset,
      limit,
      findings,
    ),
    packages: compareItems(
      packages(left.graph),
      packages(right.graph),
      offset,
      limit,
    ),
  };
  const previousSystem = systemValue(left);
  const currentSystem = systemValue(right);
  const comparableSystem =
    previousSystem?.schemaVersion === 1 &&
    currentSystem?.schemaVersion === 1 &&
    previousSystem.status === "completed" &&
    currentSystem.status === "completed";
  const systemGroups = comparableSystem
    ? {
        systemEntities: compareItems(
          previousSystem.entities.map((item) => ({ ...item })),
          currentSystem.entities.map((item) => ({ ...item })),
          offset,
          limit,
        ),
        systemRelationships: compareItems(
          previousSystem.relationships.map((item) => ({ ...item })),
          currentSystem.relationships.map((item) => ({ ...item })),
          offset,
          limit,
        ),
        systemFindings: compareItems(
          previousSystem.findings.map((item) => ({ ...item })),
          currentSystem.findings.map((item) => ({ ...item })),
          offset,
          limit,
          findings,
        ),
      }
    : {};
  const comparison = { ...groups, ...systemGroups };
  return {
    status: "complete",
    groups: comparison,
    systemStatus: comparableSystem ? "complete" : "unavailable-or-incomplete",
    offset,
    next: Object.values(comparison).some(
      (group) => offset + limit < group.total,
    )
      ? offset + limit
      : null,
  } as const;
}
