import { expect, test } from "vitest";
import { buildArchitectureGraph } from "@stacksentry/graph";
import { analyzeSources } from "@stacksentry/static-analysis";
import { runDiagnostics } from "../src/index.js";
import type { DiagnosticInput } from "../src/index.js";

async function fixture(
  incomplete = false,
  ambiguousPort = false,
  unknownRouting = false,
): Promise<DiagnosticInput> {
  const sources: Record<string, string> = {
    "frontend/main.tsx":
      'import "@demo/shared"; import "./missing"; import "./cycle.js"; fetch("http://localhost:3000/api/users", {method:"POST"}); fetch("http://localhost:3000/api/absent"); fetch("https://example.test/absent");',
    "frontend/cycle.ts": 'import type { Shape } from "./main.js";',
    "backend/server.ts":
      'import express from "express"; const app = express(); const router = express.Router(); router.get("/users", handler); app.use("/api", router); app.listen(3000);',
    "shared/index.ts": "export const value = 1;",
  };
  if (ambiguousPort)
    sources["backend/extra.ts"] =
      'import express from "express"; const app = express(); app.listen(3000);';
  if (unknownRouting)
    sources["backend/server.ts"] += "\napp.use(dynamicRouter);";
  const packages = [
    {
      scope: "frontend",
      name: "@demo/front",
      dependencies: ["@demo/back"],
      devDependencies: [],
      manifest: "frontend/package.json",
    },
    {
      scope: "backend",
      name: "@demo/back",
      dependencies: ["@demo/front", "express"],
      devDependencies: [],
      manifest: "backend/package.json",
    },
    {
      scope: "shared",
      name: "@demo/shared",
      dependencies: [],
      devDependencies: [],
      manifest: "shared/package.json",
    },
  ];
  const analysis = await analyzeSources({
    files: Object.keys(sources),
    inventory: Object.keys(sources),
    packages,
    inventoryStatus: incomplete ? "partial" : "completed",
    read: (path) =>
      Promise.resolve({ status: "ok", text: sources[path] ?? "" }),
  });
  return {
    graph: buildArchitectureGraph({
      status: analysis.status,
      analysis,
      packages,
    }),
    analysis,
    packages,
    workspaces: [
      { manifest: "package.json", patterns: ["frontend", "backend", "shared"] },
    ],
  };
}

test("runs six rules using source or manifest evidence from the actual engines", async () => {
  const input = await fixture();
  const result = runDiagnostics(input);
  expect(result.status).toBe("completed");
  expect(result.findings.map(({ ruleId }) => ruleId).sort()).toEqual([
    "api-endpoint-mismatch",
    "circular-modules",
    "http-method-mismatch",
    "undeclared-workspace-dependency",
    "unresolved-local-import",
    "workspace-package-cycle",
  ]);
  expect(
    result.findings.find(({ ruleId }) => ruleId === "circular-modules")
      ?.description,
  ).toContain("type-only");
  expect(
    result.findings.find(({ ruleId }) => ruleId === "api-endpoint-mismatch")
      ?.certainty,
  ).toBe("advisory");
  const evidence = new Set(result.evidence.map(({ id }) => id));
  expect(
    result.findings.every((finding) =>
      finding.evidence.every((id) => evidence.has(id)),
    ),
  ).toBe(true);
  expect(result).toEqual(runDiagnostics(input));
});

test("suppresses negative rules for partial input or uncertain loopback binding", async () => {
  const partial = runDiagnostics(await fixture(true));
  expect(partial.status).toBe("partial");
  expect(partial.findings.map(({ ruleId }) => ruleId).sort()).toEqual([
    "circular-modules",
    "workspace-package-cycle",
  ]);
  const ambiguous = runDiagnostics(await fixture(false, true));
  expect(
    ambiguous.findings.some(
      ({ ruleId }) =>
        ruleId.includes("mismatch") &&
        ruleId !== "undeclared-workspace-dependency",
    ),
  ).toBe(false);
  const unresolvedRoutes = runDiagnostics(await fixture(false, false, true));
  expect(
    unresolvedRoutes.findings.some(
      ({ ruleId }) => ruleId.startsWith("http-") || ruleId.startsWith("api-"),
    ),
  ).toBe(false);
});

test("isolates failed rules and supports cancellation", async () => {
  const input = await fixture();
  const result = runDiagnostics(input, [
    {
      id: "throw",
      version: 1,
      run: () => {
        throw new Error("private");
      },
    },
    { id: "empty", version: 1, run: () => [] },
  ]);
  expect(result).toMatchObject({
    status: "partial",
    warnings: [{ code: "RULE_FAILED", ruleId: "throw" }],
    statistics: { rulesRun: 2 },
  });
  expect(
    runDiagnostics({ ...input, signal: AbortSignal.abort() }),
  ).toMatchObject({ status: "cancelled", findings: [] });
});
