import cytoscape from "cytoscape";
import type { Core } from "cytoscape";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  boolean,
  edge,
  evidence,
  finding,
  graph,
  list,
  node,
  number,
  object,
  string,
} from "./api.js";
import type { Api, GraphEdge, GraphNode } from "./api.js";

const colors: Record<string, string> = {
  REPOSITORY: "#90a4ae",
  PACKAGE: "#38cfaf",
  SOURCE_FILE: "#678cff",
  MODULE: "#6ca9ff",
  DECLARATION: "#c294fa",
  EXTERNAL_DEPENDENCY: "#ffd080",
  API_ENDPOINT: "#ef89ad",
  CONFIGURATION_REFERENCE: "#eea777",
  HTTP_CLIENT_REFERENCE: "#c7e590",
};
const PAGE = 50;

export function GraphView({
  api,
  scanId,
  focus,
  mode,
  investigate,
}: {
  api: Api;
  scanId: string;
  focus: string;
  mode: "graph" | "dependencies" | "impact";
  investigate: (node: string, category: string, question: string) => void;
}) {
  const [offset, setOffset] = useState(0);
  const query = useQuery({
    queryKey: ["graph", scanId, offset],
    queryFn: () =>
      api(`/scans/${scanId}/graph?limit=${PAGE}&offset=${offset}`, graph),
  });
  return (
    <>
      {query.isPending && (
        <p className="muted" role="status">
          Loading graph…
        </p>
      )}
      {query.error && <p role="alert">{query.error.message}</p>}
      {query.data && (
        <>
          <div className="toolbar">
            <span>
              {query.data.nodes.length} of {query.data.totalNodes} nodes ·{" "}
              {query.data.totalEdges} total relationships
            </span>
            <button disabled={!offset} onClick={() => setOffset(offset - PAGE)}>
              Previous page
            </button>
            <button
              disabled={offset + PAGE >= query.data.totalNodes}
              onClick={() => setOffset(offset + PAGE)}
            >
              Next page
            </button>
          </div>
          {query.data.truncated && (
            <p className="notice">
              Showing a bounded graph page. Edges to nodes outside this page may
              be absent. Expand neighbors to explore further.
            </p>
          )}
          <Inspector
            key={scanId + ":" + String(offset) + ":" + focus}
            api={api}
            scanId={scanId}
            initial={query.data}
            focus={focus}
            mode={mode}
            investigate={investigate}
          />
        </>
      )}
    </>
  );
}

function Inspector({
  api,
  scanId,
  initial,
  focus,
  mode,
  investigate,
}: {
  api: Api;
  scanId: string;
  initial: ReturnType<typeof graph>;
  focus: string;
  mode: "graph" | "dependencies" | "impact";
  investigate: (node: string, category: string, question: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<Core | null>(null);
  const [selected, setSelected] = useState(
    focus ||
      initial.nodes.find(({ kind }) => kind === "MODULE")?.id ||
      initial.nodes[0]?.id ||
      "",
  );
  const [chosenEdge, setChosenEdge] = useState("");
  const [direction, highlight] = useState("both");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [relationship, setRelationship] = useState("");
  const [scope, setScope] = useState("");
  const [layout, setLayout] = useState<"cose" | "grid">("cose");
  const [extra, setExtra] = useState<{
    nodes: GraphNode[];
    edges: GraphEdge[];
  }>({ nodes: [], edges: [] });
  const pathFor = (id: string) =>
    `/scans/${scanId}/nodes/${encodeURIComponent(id)}`;
  const decodeLinks = (value: unknown) => {
    const data = object(value);
    return {
      edges: list(data.edges, edge),
      truncated: boolean(data.truncated),
      evidence: list(data.evidence, evidence),
      evidenceTruncated: boolean(data.evidenceTruncated),
    };
  };
  const neighbors = useQuery({
    queryKey: ["neighbors", scanId, selected],
    enabled: !!selected,
    queryFn: async () => {
      const [out, incoming] = await Promise.all([
        api(pathFor(selected) + "/dependencies?limit=20", decodeLinks),
        api(pathFor(selected) + "/dependents?limit=20", decodeLinks),
      ]);
      return { out, incoming };
    },
  });
  const selectedNode = useQuery({
    queryKey: ["node", scanId, selected],
    enabled: !!selected,
    queryFn: () => api(pathFor(selected), node),
  });
  const transitive = useQuery({
    queryKey: ["transitive", scanId, selected],
    enabled: !!selected && mode === "dependencies",
    queryFn: () =>
      api(pathFor(selected) + "/transitive?limit=25", (value) => {
        const data = object(value);
        const read = (entry: unknown) => {
          const item = object(entry);
          return { id: string(item.id), distance: number(item.distance) };
        };
        return {
          dependencies: list(data.dependencies, read),
          dependents: list(data.dependents, read),
          truncated: boolean(data.truncated),
        };
      }),
  });
  const cycles = useQuery({
    queryKey: ["cycles", scanId, selected],
    enabled: !!selected && mode === "dependencies",
    queryFn: () =>
      api(pathFor(selected) + "/cycles", (value) => {
        const data = object(value);
        return {
          items: list(data.items, finding),
          truncated: boolean(data.truncated),
        };
      }),
  });
  const impact = useQuery({
    queryKey: ["impact", scanId, selected],
    enabled: !!selected && mode === "impact",
    queryFn: () =>
      api(pathFor(selected) + "/impact?limit=50", (value) => {
        const item = object(value);
        return {
          truncated: boolean(item.truncated),
          affected: list(item.affected, (entry) => {
            const row = object(entry);
            return { id: string(row.id), distance: number(row.distance) };
          }),
        };
      }),
  });
  const expansion = useMutation({
    mutationFn: async () => {
      const edges = [
        ...(neighbors.data?.out.edges ?? []),
        ...(neighbors.data?.incoming.edges ?? []),
      ].slice(0, 12);
      const ids = new Set([
        selected,
        ...edges.flatMap(({ from, to }) => [from, to]),
      ]);
      const nodes = await Promise.all(
        [...ids].map((id) => api(pathFor(id), node)),
      );
      return { nodes, edges };
    },
    onSuccess: (result) => setExtra(result),
  });

  const elements = useMemo(() => {
    const nodes = [
      ...new Map(
        [...initial.nodes, ...extra.nodes].map((n) => [n.id, n]),
      ).values(),
    ];
    const visible = nodes.filter(
      (n) =>
        (!kind || n.kind === kind) &&
        (!scope || n.scope === scope || n.path?.startsWith(scope + "/")) &&
        (!search ||
          (n.label + " " + (n.path ?? ""))
            .toLowerCase()
            .includes(search.toLowerCase())),
    );
    const included = new Set(visible.map((n) => n.id));
    const edges = [
      ...new Map(
        [...initial.edges, ...extra.edges].map((e) => [e.id, e]),
      ).values(),
    ].filter(
      (e) =>
        included.has(e.from) &&
        included.has(e.to) &&
        (!relationship || e.kind === relationship),
    );
    return { visible, edges };
  }, [initial, extra, kind, scope, search, relationship]);

  useEffect(() => {
    if (!container.current || mode !== "graph") return;
    const cy = cytoscape({
      container: container.current,
      elements: [
        ...elements.visible.map((n) => ({
          data: {
            id: n.id,
            color: colors[n.kind] ?? "#8d9bb1",
            label: n.label,
          },
        })),
        ...elements.edges.map((e) => ({
          data: { id: e.id, source: e.from, target: e.to },
        })),
      ],
      style: [
        {
          selector: "node",
          style: {
            "background-color": "data(color)",
            label: "data(label)",
            width: 21,
            height: 21,
            color: "#c0cee0",
            "font-size": 11,
            "text-max-width": "90px",
            "text-wrap": "ellipsis",
            "text-margin-y": 8,
          },
        },
        {
          selector: "edge",
          style: {
            width: 1,
            "line-color": "#445670",
            "target-arrow-color": "#697d9a",
            "target-arrow-shape": "triangle",
            "curve-style": "bezier",
            "arrow-scale": 0.65,
          },
        },
        {
          selector: ".selected",
          style: {
            "border-width": 3,
            "border-color": "#fff",
            "line-color": "#6cf1d2",
          },
        },
        {
          selector: ".near",
          style: {
            width: 3,
            "line-color": "#38cfaf",
            "target-arrow-color": "#38cfaf",
          },
        },
      ],
      layout: { name: layout, animate: false, padding: 40 },
      minZoom: 0.15,
      maxZoom: 5,
    });
    canvas.current = cy;
    cy.on("tap", "node", (event) => {
      const target = event.target as cytoscape.NodeSingular;
      setSelected(target.id());
      setChosenEdge("");
    });
    cy.on("tap", "edge", (event) => {
      const target = event.target as cytoscape.EdgeSingular;
      setChosenEdge(target.id());
    });
    return () => {
      cy.destroy();
      canvas.current = null;
    };
  }, [elements, layout, mode]);

  useEffect(() => {
    const cy = canvas.current;
    if (!cy) return;
    cy.elements().removeClass("selected near");
    if (selected) {
      const current = cy.getElementById(selected);
      current.addClass("selected");
      const related =
        direction === "out"
          ? current.outgoers()
          : direction === "in"
            ? current.incomers()
            : current.neighborhood();
      related.edges().addClass("near");
      related.nodes().addClass("selected");
    }
    if (chosenEdge) cy.getElementById(chosenEdge).addClass("selected");
  }, [selected, chosenEdge, elements, layout, direction]);

  const proof = new Map(
    [
      ...initial.evidence,
      ...(neighbors.data?.out.evidence ?? []),
      ...(neighbors.data?.incoming.evidence ?? []),
    ].map((item) => [item.id, item.location]),
  );
  const chosen = [
    ...elements.edges,
    ...(neighbors.data?.out.edges ?? []),
    ...(neighbors.data?.incoming.edges ?? []),
  ].find(({ id }) => id === chosenEdge);
  const kinds = [
    ...new Set([...initial.nodes, ...extra.nodes].map((n) => n.kind)),
  ].sort();
  const labels = new Map(
    [...initial.nodes, ...extra.nodes].map(({ id, label }) => [id, label]),
  );
  return (
    <>
      <div className="toolbar filters">
        <label>
          Search nodes
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Module or path"
          />
        </label>
        <label>
          Node type
          <select
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            <option value="">All types</option>
            {kinds.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Relationship
          <select
            value={relationship}
            onChange={(event) => setRelationship(event.target.value)}
          >
            <option value="">All relationships</option>
            {[...new Set(initial.edges.map((entry) => entry.kind))].map(
              (name) => (
                <option key={name}>{name}</option>
              ),
            )}
          </select>
        </label>
        <label>
          Package
          <select
            value={scope}
            onChange={(event) => setScope(event.target.value)}
          >
            <option value="">All packages</option>
            {initial.nodes
              .filter((n) => n.kind === "PACKAGE" && n.scope)
              .map((n) => (
                <option key={n.id} value={n.scope}>
                  {n.label}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="graph-area">
        <section className="panel graph-panel">
          {mode === "graph" && (
            <>
              <div className="toolbar">
                <h2>Graph canvas</h2>
                <label>
                  Highlight
                  <select
                    value={direction}
                    onChange={(e) => highlight(e.target.value)}
                  >
                    <option value="both">All neighbors</option>
                    <option value="out">Dependencies</option>
                    <option value="in">Affected consumers</option>
                  </select>
                </label>
                <button
                  disabled={!selected}
                  onClick={() => {
                    const cy = canvas.current;
                    if (cy) {
                      const n = cy.getElementById(selected);
                      if (n.length) cy.fit(n.closedNeighborhood(), 45);
                    }
                  }}
                >
                  Focus neighborhood
                </button>
                {extra.nodes.length > 0 && (
                  <button onClick={() => setExtra({ nodes: [], edges: [] })}>
                    Collapse expansion
                  </button>
                )}
                <div className="row">
                  <button
                    onClick={() =>
                      canvas.current?.zoom(canvas.current.zoom() * 1.2)
                    }
                  >
                    Zoom in
                  </button>
                  <button
                    onClick={() =>
                      canvas.current?.zoom(canvas.current.zoom() / 1.2)
                    }
                  >
                    Zoom out
                  </button>
                  <button onClick={() => canvas.current?.fit(undefined, 40)}>
                    Fit graph
                  </button>
                  <button
                    onClick={() =>
                      setLayout(layout === "cose" ? "grid" : "cose")
                    }
                  >
                    {layout === "cose" ? "Use grid" : "Use force layout"}
                  </button>
                </div>
              </div>
              <div
                className="canvas"
                ref={container}
                aria-label="Interactive architecture graph"
              />
              <ul className="legend">
                {kinds.map((name) => (
                  <li key={name}>
                    <i style={{ background: colors[name] ?? "#8d9bb1" }} />
                    {name}
                  </li>
                ))}
              </ul>
            </>
          )}
          <details open={mode !== "graph"}>
            <summary>Accessible node list ({elements.visible.length})</summary>
            <div className="node-list">
              {elements.visible.map((n) => (
                <button
                  key={n.id}
                  aria-pressed={selected === n.id}
                  onClick={() => {
                    setSelected(n.id);
                    setChosenEdge("");
                  }}
                >
                  {n.label}
                  <small>{n.kind}</small>
                </button>
              ))}
            </div>
          </details>
        </section>
        <section className="panel inspector">
          <h2>Node inspector</h2>
          {selectedNode.data ? (
            <>
              <b>{selectedNode.data.label}</b>
              <p className="muted path">
                {selectedNode.data.path ?? selectedNode.data.kind}
              </p>
              <div className="toolbar">
                <button
                  onClick={() =>
                    investigate(
                      selected,
                      "overview",
                      "Explain the selected component.",
                    )
                  }
                >
                  Explain this component
                </button>
                <button
                  onClick={() =>
                    investigate(
                      selected,
                      "dependency",
                      "Explain dependencies of the selected component.",
                    )
                  }
                >
                  Investigate dependencies
                </button>
                <button
                  onClick={() =>
                    investigate(
                      selected,
                      "impact",
                      "Explain potential static impact of the selected component.",
                    )
                  }
                >
                  Explain potential impact
                </button>
              </div>
            </>
          ) : (
            <p className="muted">Select a node to investigate.</p>
          )}
          {selectedNode.error && (
            <p role="alert">{selectedNode.error.message}</p>
          )}
          {neighbors.data && (
            <>
              <button
                disabled={expansion.isPending}
                onClick={() => expansion.mutate()}
              >
                Expand neighbors
              </button>
              {expansion.isSuccess && (
                <p className="muted">
                  Expanded neighborhood · {extra.nodes.length} nodes
                </p>
              )}
              {expansion.error && <p role="alert">{expansion.error.message}</p>}
              <h3>Outgoing dependencies ({neighbors.data.out.edges.length})</h3>
              {neighbors.data.out.edges.map((e) => (
                <button
                  className="relationship"
                  key={e.id}
                  onClick={() => {
                    setSelected(e.to);
                    setChosenEdge(e.id);
                  }}
                >
                  {e.kind} → {labels.get(e.to) ?? e.to}
                </button>
              ))}
              <h3>
                Incoming dependents ({neighbors.data.incoming.edges.length})
              </h3>
              {neighbors.data.incoming.edges.map((e) => (
                <button
                  className="relationship"
                  key={e.id}
                  onClick={() => {
                    setSelected(e.from);
                    setChosenEdge(e.id);
                  }}
                >
                  {e.kind} ← {labels.get(e.from) ?? e.from}
                </button>
              ))}
              {(neighbors.data.incoming.truncated ||
                neighbors.data.out.truncated) && (
                <p className="notice">
                  Direct relationship results are truncated.
                </p>
              )}
            </>
          )}
          {chosen && (
            <>
              <h3>Selected relationship</h3>
              <p>
                {chosen.kind}
                {chosen.typeOnly ? " · type-only" : ""}
              </p>
              {chosen.evidence
                .map((id) => proof.get(id))
                .filter((location) => location !== undefined)
                .map((location) => (
                  <p className="path" key={location}>
                    {location}
                  </p>
                ))}
              {(initial.evidenceTruncated ||
                neighbors.data?.out.evidenceTruncated ||
                neighbors.data?.incoming.evidenceTruncated) && (
                <p className="muted">Evidence is bounded for this page.</p>
              )}
            </>
          )}
          {mode === "dependencies" && (
            <>
              <h3>Transitive dependencies</h3>
              {transitive.data?.dependencies.map(({ id, distance }) => (
                <button
                  className="relationship"
                  key={id}
                  onClick={() => setSelected(id)}
                >
                  {distance} hops · {id}
                </button>
              ))}
              <h3>Transitive dependents</h3>
              {transitive.data?.dependents.map(({ id, distance }) => (
                <button
                  className="relationship"
                  key={id}
                  onClick={() => setSelected(id)}
                >
                  {distance} hops · {id}
                </button>
              ))}
              {transitive.data?.truncated && (
                <p className="notice">Transitive results truncated.</p>
              )}
              {transitive.error && (
                <p role="alert">{transitive.error.message}</p>
              )}
              <h3>Observed dependency cycles</h3>
              {cycles.data?.items.map((item) => (
                <div className="detail-row" key={item.id}>
                  {item.title}
                </div>
              ))}
              {cycles.data?.items.length === 0 && (
                <p className="muted">No stored cycle finding for this node.</p>
              )}
              {cycles.data?.truncated && (
                <p className="notice">Cycle results truncated.</p>
              )}
              {cycles.error && <p role="alert">{cycles.error.message}</p>}
            </>
          )}
          {mode === "impact" && (
            <>
              <h3>Potential static impact</h3>
              <p className="muted">
                Distance follows incoming dependency edges. It describes
                potential impact.
              </p>
              {impact.error && <p role="alert">{impact.error.message}</p>}
              {impact.data?.affected.map(({ id, distance }) => (
                <button
                  className="relationship"
                  key={id}
                  onClick={() => setSelected(id)}
                >
                  {distance} hops · {id}
                </button>
              ))}
              {impact.data?.affected.length === 0 && (
                <p className="muted">No affected nodes in this query.</p>
              )}
              {impact.data?.truncated && (
                <p className="notice">Impact result truncated.</p>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
