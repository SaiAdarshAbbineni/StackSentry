import { expect, test } from "vitest";
import { review, observe, publicFile } from "../src/review.js";
import type { ReviewInput } from "../src/review.js";
function sample(): ReviewInput {
  return {
    status: "completed",
    system: {
      status: "completed",
      schemaVersion: 1,
      entities: [],
      relationships: [],
      findings: [],
      sources: [],
      warnings: [],
      durationMs: 0,
      infrastructure: {
        deployments: [],
        dockerfiles: [],
        warnings: [],
        durationMs: 0,
      },
    },
    evidence: [],
    findings: [],
    graph: { nodes: [], edges: [] },
  };
}
test("reverse paths stop on cycles and retain direct dependencies", () => {
  const a = observe(sample());
  a.reverse.set("a", new Set(["b"]));
  a.reverse.set("b", new Set(["a", "c"]));
  a.links.set("a", new Set(["b"]));
  const output = review(a, undefined, ["a"]);
  expect(output.impacts[0]).toMatchObject({
    paths: [
      ["a", "b"],
      ["a", "b", "c"],
    ],
    direct: ["b"],
  });
});
test("high fan-out marks coverage incomplete and cancellation stops traversal", () => {
  const a = observe(sample());
  a.reverse.set("a", new Set(Array.from({ length: 300 }, (_, i) => String(i))));
  const output = review(a, undefined, ["a"]);
  expect(output.coverage).toBe("partial");
  expect(output.impacts[0]?.paths).toHaveLength(127);
  expect(() =>
    review(a, undefined, ["a"], "warning", AbortSignal.abort()),
  ).toThrow();
});
test("omitted sources and partial comparisons cannot resolve a finding", () => {
  const base = observe(sample()),
    head = observe(sample());
  base.findings.push({
    rule: "test-rule",
    proof: "v1",
    key: "k",
    severity: "warning",
    certainty: "supported",
    locations: [{ file: "x.ts", line: 2, column: 1 }],
    guidance: "Inspect",
  });
  expect(review(head, base).findings[0]?.state).toBe("unknown");
  head.modules.add("x.ts");
  expect(review(head, base).findings[0]?.state).toBe("resolved");
  head.partial = true;
  expect(review(head, base).findings[0]?.state).toBe("unknown");
  head.partial = false;
  head.findings.push({ ...base.findings[0]!, proof: "v2" });
  expect(review(head, base)).toMatchObject({
    violations: 0,
    findings: [{ state: "changed-evidence" }],
  });
  head.findings[0]!.severity = "error";
  expect(review(head, base, [], "error").violations).toBe(1);
});
test("missing evidence prevents strict success and private paths are opaque", () => {
  const data = sample();
  data.system?.findings.push({
    title: "secret",
    investigation: "secret",
    severity: "error",
    ruleId: "example",
    id: "1",
    ruleVersion: 1,
    certainty: "supported",
    evidence: ["missing"],
    entities: [],
  });
  expect(review(observe(data)).coverage).toBe("partial");
  for (const path of [
    "../outside",
    "/etc/passwd",
    "C:\\private",
    "src/.env.local",
    "src/github_token.ts",
    "x](url)",
  ])
    expect(publicFile(path)).toMatch(/^redacted\//u);
});
