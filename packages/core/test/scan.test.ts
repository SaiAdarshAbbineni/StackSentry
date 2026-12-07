import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import fixtures from "../../../tools/intelligence-fixtures.json" with { type: "json" };
import { scanRepository } from "../src/index.js";
import type { ScanProgress } from "../src/index.js";

test.each([
  { sources: fixtures.valid, rules: [] },
  {
    sources: fixtures.broken,
    rules: ["circular-modules", "unresolved-local-import"],
  },
  { sources: fixtures.monorepo, rules: ["workspace-package-cycle"] },
  {
    sources: fixtures.fullStack,
    rules: [
      "api-endpoint-mismatch",
      "http-method-mismatch",
      "undeclared-workspace-dependency",
    ],
  },
])("real pipeline produces rules $rules", async ({ sources, rules }) => {
  const root = await mkdtemp(
    join(await realpath(tmpdir()), "stacksentry-pipeline-"),
  );
  try {
    for (const [path, text] of Object.entries(sources)) {
      const target = join(root, ...path.split("/"));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, text);
    }
    const events: ScanProgress[] = [];
    const report = await scanRepository(root, {
      onProgress: (event) => events.push(event),
    });
    expect(report.status).toBe("completed");
    expect(report.stages.map(({ status }) => status)).toEqual(
      Array<string>(5).fill("completed"),
    );
    expect(
      report.diagnostics?.findings.map(({ ruleId }) => ruleId).sort(),
    ).toEqual(rules);
    const evidence = new Set(report.evidence.map(({ id }) => id));
    expect(
      report.diagnostics?.findings.every((finding) =>
        finding.evidence.every((id) => evidence.has(id)),
      ),
    ).toBe(true);
    expect(events.filter(({ type }) => type === "STAGE_STARTED")).toHaveLength(
      5,
    );
    const partial = await scanRepository(root, { maxFiles: 0 });
    expect(partial).toMatchObject({
      status: "partial",
      profile: { status: "partial" },
      graph: { status: "partial" },
    });
    const cancelled = await scanRepository(root, {
      signal: AbortSignal.abort(),
    });
    expect(cancelled).toMatchObject({
      status: "cancelled",
      staticAnalysis: null,
      diagnostics: null,
    });
    const failed = await scanRepository(join(root, "missing"));
    expect(failed).toMatchObject({
      status: "failed",
      warnings: [{ stage: "discovery", code: "ROOT_NOT_FOUND" }],
      stages: [
        { status: "failed" },
        { status: "skipped" },
        { status: "skipped" },
        { status: "skipped" },
        { status: "skipped" },
      ],
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
