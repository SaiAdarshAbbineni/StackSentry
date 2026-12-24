import { observe, review } from "../packages/core/dist/index.js";
import { render } from "../apps/cli/dist/workflow.js";
import assert from "node:assert/strict";
function graph(size, changed) {
  const nodes = Array.from({ length: size }, (_, i) => ({
    id: String(i),
    kind: "MODULE",
    properties: { label: String(i), path: "apps/demo/" + i + ".ts" },
  }));
  const edges = nodes.slice(1).map((n) => ({
    from: n.id,
    to: String(Math.floor((Number(n.id) - 1) / 4)),
    kind: "IMPORTS",
    evidence: [],
    typeOnly: false,
  }));
  if (changed)
    edges.push({
      from: "0",
      to: String(size - 1),
      kind: "IMPORTS",
      evidence: [],
      typeOnly: false,
    });
  const sources = nodes
    .slice(0, 20)
    .map((n) => ({ id: n.id, file: n.properties.path, line: 1, column: 1 }));
  const findings = changed
    ? sources.map((s) => ({
        id: s.id,
        ruleId: "governance-forbid-layer",
        ruleVersion: 1,
        entities: [s.id],
        evidence: [s.id],
        severity: "error",
        certainty: "supported",
      }))
    : [];
  return observe({
    status: "completed",
    graph: { nodes, edges },
    findings: [],
    evidence: [],
    system: {
      status: "completed",
      relationships: [],
      sources,
      findings,
      infrastructure: { deployments: [], dockerfiles: [] },
    },
  });
}
for (const size of [100, 1000, 2000]) {
  const a = graph(size, false),
    b = graph(size, true);
  const seeds = Array.from({ length: 20 }, (_, i) => "apps/demo/" + i + ".ts");
  const report = review(b, a, seeds);
  assert.equal(report.violations, 20);
  assert.equal(report.coverage, size === 100 ? "completed" : "partial");
  const median = (fn) =>
    Array.from({ length: 11 }, () => {
      const t = performance.now();
      fn();
      return +(performance.now() - t).toFixed(3);
    }).sort((x, y) => x - y)[5];
  console.log(
    JSON.stringify({
      size,
      coverage: report.coverage,
      impact: median(() => review(b, undefined, seeds)),
      comparison: median(() => review(b, a)),
      markdown: median(() => render(report, "markdown")),
      sarif: median(() => render(report, "sarif")),
    }),
  );
}
