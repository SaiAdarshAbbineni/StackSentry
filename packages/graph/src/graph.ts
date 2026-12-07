import { edgeKinds, nodeKinds } from "./types.js";
import type {
  GraphEdge,
  GraphNode,
  GraphSnapshot,
  TraversalOptions,
} from "./types.js";

const dependencies = new Set(["IMPORTS", "RE_EXPORTS", "DEPENDS_ON"]);
const nodeKindsSet = new Set(nodeKinds);
const edgeKindsSet = new Set(edgeKinds);

export function compareIds(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export class ArchitectureGraph {
  readonly #snapshot: GraphSnapshot;
  readonly #nodes = new Map<string, GraphNode>();
  readonly #incoming = new Map<string, GraphEdge[]>();
  readonly #outgoing = new Map<string, GraphEdge[]>();

  constructor(snapshot: GraphSnapshot) {
    if (snapshot.schemaVersion !== 1)
      throw new Error("Unsupported graph schema.");
    const nodes = [...snapshot.nodes].sort(compareIds);
    const edges = [...snapshot.edges].sort(compareIds);
    const evidence = [...snapshot.evidence].sort(compareIds);
    const evidenceIds = new Set<string>();
    const relationships = new Set<string>();
    for (const entry of evidence) {
      if (entry.id === "" || evidenceIds.has(entry.id))
        throw new Error("Duplicate or empty evidence identifier.");
      evidenceIds.add(entry.id);
    }
    for (const node of nodes) {
      if (
        node.id === "" ||
        this.#nodes.has(node.id) ||
        !nodeKindsSet.has(node.kind)
      )
        throw new Error("Invalid or duplicate graph node.");
      this.#nodes.set(node.id, node);
      this.#incoming.set(node.id, []);
      this.#outgoing.set(node.id, []);
    }
    const edgeIds = new Set<string>();
    for (const edge of edges) {
      const incoming = this.#incoming.get(edge.to);
      const outgoing = this.#outgoing.get(edge.from);
      const relationship = JSON.stringify([
        edge.kind,
        edge.from,
        edge.to,
        edge.typeOnly,
      ]);
      if (
        !incoming ||
        !outgoing ||
        edge.id === "" ||
        edgeIds.has(edge.id) ||
        relationships.has(relationship) ||
        !edgeKindsSet.has(edge.kind) ||
        edge.evidence.some((id) => !evidenceIds.has(id))
      ) {
        throw new Error("Invalid or duplicate graph edge.");
      }
      relationships.add(relationship);
      edgeIds.add(edge.id);
      incoming.push(edge);
      outgoing.push(edge);
    }
    this.#snapshot = { ...snapshot, nodes, edges, evidence };
  }

  serialize(): GraphSnapshot {
    return this.#snapshot;
  }

  node(id: string): GraphNode | undefined {
    return this.#nodes.get(id);
  }

  relationships(
    id: string,
    { direction = "outgoing", includeTypeOnly = true }: TraversalOptions = {},
  ): readonly GraphEdge[] {
    const index = direction === "incoming" ? this.#incoming : this.#outgoing;
    return (index.get(id) ?? []).filter(
      (edge) =>
        dependencies.has(edge.kind) && (includeTypeOnly || !edge.typeOnly),
    );
  }

  directDependencies(
    id: string,
    options: TraversalOptions = {},
  ): readonly GraphEdge[] {
    return this.relationships(id, { ...options, direction: "outgoing" });
  }

  directDependents(
    id: string,
    options: TraversalOptions = {},
  ): readonly GraphEdge[] {
    return this.relationships(id, { ...options, direction: "incoming" });
  }
}

function traversalLimit(value = 50_000): number {
  if (!Number.isSafeInteger(value) || value < 1)
    throw new RangeError("Traversal limit must be a positive integer.");
  return value;
}

export function breadthFirst(
  graph: ArchitectureGraph,
  start: string,
  options: TraversalOptions = {},
) {
  const limit = traversalLimit(options.maxVisited);
  const queue = graph.node(start) ? [start] : [];
  const distances = new Map(queue.map((id) => [id, 0]));
  const predecessor = new Map<string, { node: string; edge: string }>();
  let truncated = false;
  for (let index = 0; index < queue.length; index++) {
    if (options.signal?.aborted) {
      truncated = true;
      break;
    }
    const node = queue[index];
    if (!node) break;
    for (const edge of graph.relationships(node, options)) {
      const next = options.direction === "incoming" ? edge.from : edge.to;
      if (distances.has(next)) continue;
      if (queue.length >= limit) {
        truncated = true;
        continue;
      }
      distances.set(next, (distances.get(node) ?? 0) + 1);
      predecessor.set(next, { node, edge: edge.id });
      queue.push(next);
    }
  }
  return { distances, predecessor, truncated };
}

export function depthFirst(
  graph: ArchitectureGraph,
  start: string,
  options: TraversalOptions = {},
) {
  const limit = traversalLimit(options.maxVisited);
  const pending = graph.node(start) ? [start] : [];
  const nodes = new Set<string>();
  while (pending.length > 0) {
    if (options.signal?.aborted) return { nodes: [...nodes], truncated: true };
    const id = pending.pop();
    if (!id || nodes.has(id)) continue;
    if (nodes.size >= limit) return { nodes: [...nodes], truncated: true };
    nodes.add(id);
    const edges = [...graph.relationships(id, options)].reverse();
    for (const edge of edges)
      pending.push(options.direction === "incoming" ? edge.from : edge.to);
  }
  return { nodes: [...nodes], truncated: false };
}

export function shortestPath(
  graph: ArchitectureGraph,
  start: string,
  end: string,
  options: TraversalOptions = {},
) {
  const { distances, predecessor, truncated } = breadthFirst(
    graph,
    start,
    options,
  );
  if (!distances.has(end)) return { nodes: null, edges: null, truncated };
  const nodes = [end];
  const edges: string[] = [];
  let cursor = end;
  while (cursor !== start) {
    const parent = predecessor.get(cursor);
    if (!parent) throw new Error("Invalid traversal predecessor.");
    cursor = parent.node;
    nodes.push(cursor);
    edges.push(parent.edge);
  }
  return { nodes: nodes.reverse(), edges: edges.reverse(), truncated };
}

export function impact(
  graph: ArchitectureGraph,
  target: string,
  options: TraversalOptions = {},
) {
  const { distances, predecessor, truncated } = breadthFirst(graph, target, {
    ...options,
    direction: "incoming",
  });
  return {
    affected: [...distances]
      .filter(([id]) => id !== target)
      .map(([id, distance]) => ({
        id,
        distance,
        via: predecessor.get(id)?.edge ?? null,
      })),
    truncated,
  };
}

export function dependencyCycles(
  graph: ArchitectureGraph,
  options: TraversalOptions & {
    nodeKinds?: readonly GraphNode["kind"][];
    eligible?: ReadonlySet<string>;
  } = {},
): { components: string[][]; truncated: boolean } {
  const eligible = new Set(
    graph
      .serialize()
      .nodes.filter(
        ({ kind, id }) =>
          (!options.eligible || options.eligible.has(id)) &&
          (!options.nodeKinds || options.nodeKinds.includes(kind)),
      )
      .map(({ id }) => id),
  );
  if (
    eligible.size > traversalLimit(options.maxVisited) ||
    options.signal?.aborted
  ) {
    return { components: [], truncated: true };
  }
  const visited = new Set<string>();
  const finished: string[] = [];
  for (const start of eligible) {
    if (visited.has(start)) continue;
    const pending = [{ id: start, finish: false }];
    while (pending.length > 0) {
      if (options.signal?.aborted) return { components: [], truncated: true };
      const frame = pending.pop();
      if (!frame) break;
      if (frame.finish) {
        finished.push(frame.id);
        continue;
      }
      if (visited.has(frame.id)) continue;
      visited.add(frame.id);
      pending.push({ id: frame.id, finish: true });
      for (const edge of graph.directDependencies(frame.id, options)) {
        if (eligible.has(edge.to) && !visited.has(edge.to))
          pending.push({ id: edge.to, finish: false });
      }
    }
  }
  visited.clear();
  const components: string[][] = [];
  for (const start of finished.reverse()) {
    if (visited.has(start)) continue;
    const component: string[] = [];
    const pending = [start];
    visited.add(start);
    while (pending.length > 0) {
      if (options.signal?.aborted) return { components: [], truncated: true };
      const id = pending.pop();
      if (!id) break;
      component.push(id);
      for (const edge of graph.directDependents(id, options)) {
        if (eligible.has(edge.from) && !visited.has(edge.from)) {
          visited.add(edge.from);
          pending.push(edge.from);
        }
      }
    }
    if (
      component.length > 1 ||
      graph.directDependencies(start, options).some((edge) => edge.to === start)
    ) {
      components.push(component.sort());
    }
  }
  components.sort((a, b) => ((a[0] ?? "") < (b[0] ?? "") ? -1 : 1));
  return { components, truncated: false };
}
