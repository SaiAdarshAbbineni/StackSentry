import { expect, test } from "vitest";
import { analyzeSources } from "@stacksentry/static-analysis";
import {
  ArchitectureGraph,
  breadthFirst,
  buildArchitectureGraph,
  dependencyCycles,
  depthFirst,
  graphId,
  impact,
  shortestPath,
} from "../src/index.js";
import type { GraphEdge, GraphNode, GraphSnapshot } from "../src/index.js";

function snapshot(
  nodes: GraphNode[] = [],
  edges: GraphEdge[] = [],
): GraphSnapshot {
  return {
    schemaVersion: 1,
    status: "completed",
    nodes,
    edges,
    evidence: [],
    warnings: [],
  };
}
function moduleNode(id: string): GraphNode {
  return { id, kind: "MODULE", properties: { label: id } };
}
function link(from: string, to: string, typeOnly = false): GraphEdge {
  return {
    id: JSON.stringify([from, to, typeOnly]),
    kind: "IMPORTS",
    from,
    to,
    typeOnly,
    basis: "inferred",
    evidence: [],
  };
}

test("validates empty graphs, duplicate nodes and invalid edges", () => {
  expect(new ArchitectureGraph(snapshot()).serialize().nodes).toEqual([]);
  expect(
    () => new ArchitectureGraph(snapshot([moduleNode("a"), moduleNode("a")])),
  ).toThrow("graph node");
  expect(
    () => new ArchitectureGraph(snapshot([moduleNode("a")], [link("a", "b")])),
  ).toThrow("graph edge");
  expect(
    () =>
      new ArchitectureGraph(
        snapshot(
          [moduleNode("a")],
          [{ ...link("a", "a"), evidence: ["missing"] }],
        ),
      ),
  ).toThrow("graph edge");
});

test("finds shortest paths, reverse impact, disconnected nodes and bounded traversal", () => {
  const graph = new ArchitectureGraph(
    snapshot(["a", "b", "c", "d", "e"].map(moduleNode), [
      link("a", "b"),
      link("a", "c"),
      link("b", "d"),
      link("c", "d"),
    ]),
  );
  expect(graph.directDependencies("a").map(({ to }) => to)).toEqual(["b", "c"]);
  expect(graph.directDependents("d").map(({ from }) => from)).toEqual([
    "b",
    "c",
  ]);
  expect(shortestPath(graph, "a", "d").nodes).toEqual(["a", "b", "d"]);
  expect(shortestPath(graph, "a", "e").nodes).toBeNull();
  expect(
    impact(graph, "d").affected.map(({ id, distance }) => [id, distance]),
  ).toEqual([
    ["b", 1],
    ["c", 1],
    ["a", 2],
  ]);
  expect(breadthFirst(graph, "a", { maxVisited: 2 }).truncated).toBe(true);
  expect(depthFirst(graph, "a").nodes).toEqual(["a", "b", "d", "c"]);
  expect(
    depthFirst(graph, "a", { signal: AbortSignal.abort() }).truncated,
  ).toBe(true);
});

test("finds self-loops and mixed cycles with an iterative walk through a long chain", () => {
  const nodes = Array.from({ length: 5001 }, (_, index) =>
    moduleNode(String(index)),
  );
  const edges = nodes
    .slice(1)
    .map((node, index) => link(String(index), node.id));
  edges.push(link("5000", "0", true), link("4000", "4000"));
  const graph = new ArchitectureGraph(snapshot(nodes, edges));
  expect(shortestPath(graph, "0", "5000").nodes).toHaveLength(5001);
  expect(dependencyCycles(graph).components[0]).toHaveLength(5001);
  expect(
    dependencyCycles(graph, { includeTypeOnly: false }).components,
  ).toEqual([["4000"]]);
  expect(dependencyCycles(graph, { maxVisited: 10 })).toEqual({
    components: [],
    truncated: true,
  });
});

test("builds stable graph IDs, merges evidence, and preserves partial analysis and limits", async () => {
  const paths = ["a.ts", "b.ts"];
  const analysis = await analyzeSources({
    files: paths,
    inventory: paths,
    packages: [],
    inventoryStatus: "partial",
    read: (path) =>
      Promise.resolve({
        status: "ok",
        text:
          path === "a.ts"
            ? 'import "./b.js"; import "./b.js"; export const value = 1;'
            : "export const b = 2;",
      }),
  });
  const input = { analysis, status: "completed" as const, packages: [] };
  const graph = buildArchitectureGraph(input);
  expect(graph.serialize().status).toBe("partial");
  const outgoing = graph.directDependencies(graphId("MODULE", "a.ts"));
  expect(outgoing).toHaveLength(1);
  expect(outgoing[0]?.evidence).toHaveLength(2);
  expect(graph.serialize()).toEqual(
    buildArchitectureGraph({
      ...input,
      analysis: { ...analysis, modules: [...analysis.modules].reverse() },
    }).serialize(),
  );
  const limited = buildArchitectureGraph({ ...input, maxNodes: 1 }).serialize();
  expect(limited).toMatchObject({
    status: "partial",
    warnings: ["GRAPH_LIMIT"],
    edges: [],
  });
});
