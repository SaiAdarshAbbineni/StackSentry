import type { ScanSnapshot } from "@stacksentry/storage";
import { expect, test } from "vitest";
import { compareSnapshots } from "../src/snapshot-comparison.js";

function snapshot(label: string, version = 1): ScanSnapshot {
  return {
    schemaVersion: 1,
    report: { status: "completed" },
    graph: {
      schemaVersion: version,
      status: "completed",
      nodes: [{ id: "p", kind: "PACKAGE", properties: { label } }],
      edges: [],
    },
    findings: [],
    evidence: [],
  };
}

test("compares stable identifiers and ignores volatile report timings", () => {
  const before = snapshot("old");
  const after = snapshot("new");
  before.report.durationMs = 10;
  after.report.durationMs = 50;
  after.graph?.nodes.push({
    id: "module",
    kind: "MODULE",
    properties: { label: "added" },
  });
  after.graph?.edges.push({
    id: "edge",
    from: "p",
    to: "module",
    evidence: [],
  });
  expect(compareSnapshots(before, after, 0, 1)).toMatchObject({
    status: "complete",
    next: 1,
    groups: {
      nodes: { counts: { added: 1, removed: 0, changed: 1 } },
      relationships: { counts: { added: 1 } },
      packages: { counts: { changed: 1 } },
    },
  });
  expect(compareSnapshots(after, before, 0, 10)).toMatchObject({
    groups: {
      nodes: { counts: { removed: 1 } },
      relationships: { counts: { removed: 1 } },
    },
  });
  expect(compareSnapshots(after, after, 0, 10)).toMatchObject({
    groups: { nodes: { total: 0 } },
  });
});

test("pairs a uniquely identifiable finding whose evidence moved", () => {
  const before = snapshot("package");
  const after = snapshot("package");
  const shared = { ruleId: "rule", ruleVersion: 1, entities: ["p"] };
  before.findings.push({ ...shared, id: "first", evidence: ["old"] });
  after.findings.push({ ...shared, id: "second", evidence: ["new"] });
  expect(compareSnapshots(before, after, 0, 10)).toMatchObject({
    groups: {
      findings: {
        counts: { added: 0, removed: 0, changed: 1 },
        items: [
          { before: { evidence: ["old"] }, after: { evidence: ["new"] } },
        ],
      },
    },
  });
});

test("incomplete or incompatible snapshots produce no resolution claims", () => {
  const before = snapshot("package");
  const incomplete = snapshot("package");
  incomplete.report.status = "partial";
  expect(compareSnapshots(before, incomplete, 0, 20)).not.toHaveProperty(
    "groups",
  );
  expect(compareSnapshots(before, incomplete, 0, 20)).toMatchObject({
    status: "incomplete",
  });
  expect(compareSnapshots(before, snapshot("package", 2), 0, 20)).toMatchObject(
    { status: "incompatible" },
  );
  expect(compareSnapshots(before, null, 0, 20)).toMatchObject({
    status: "incomplete",
  });
});
