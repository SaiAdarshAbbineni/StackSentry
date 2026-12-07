import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import fixtures from "./intelligence-fixtures.json" with { type: "json" };

const cli = fileURLToPath(
  new URL("../apps/cli/dist/index.js", import.meta.url),
);
const repo = fileURLToPath(new URL("../", import.meta.url));
const temporary = await mkdtemp(
  join(await realpath(tmpdir()), "stacksentry-verification-"),
);
const expected = {
  valid: [],
  broken: ["circular-modules", "unresolved-local-import"],
  monorepo: ["workspace-package-cycle"],
  fullStack: [
    "api-endpoint-mismatch",
    "http-method-mismatch",
    "undeclared-workspace-dependency",
  ],
};

function invoke(root, ...args) {
  const [command, ...options] = args;
  const result = spawnSync(process.execPath, [cli, command, root, ...options], {
    encoding: "utf8",
    timeout: 20_000,
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  return result.stdout;
}

try {
  for (const [name, contents] of [
    ["StackSentry", null],
    ...Object.entries(fixtures),
  ]) {
    const root = contents ? join(temporary, name) : repo;
    if (contents) {
      for (const [path, text] of Object.entries(contents)) {
        const target = join(root, ...path.split("/"));
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, text);
      }
    }
    const human = invoke(root, "scan");
    assert.match(human, /Status: completed/u);
    const scan = JSON.parse(invoke(root, "scan", "--format", "json"));
    const graph = JSON.parse(invoke(root, "graph", "--format", "json"));
    const diagnose = JSON.parse(invoke(root, "diagnose", "--format", "json"));
    assert.equal(scan.schemaVersion, 1);
    assert.equal(scan.status, "completed");
    assert.equal(graph.graph.nodes.length, scan.graphSummary.nodes);
    assert.deepEqual(diagnose.diagnostics.findings, scan.diagnostics.findings);
    const ruleIds = [
      ...new Set(scan.diagnostics.findings.map(({ ruleId }) => ruleId)),
    ].sort();
    if (contents) assert.deepEqual(ruleIds, expected[name]);
    console.log(
      JSON.stringify({
        fixture: name,
        status: scan.status,
        files: scan.profile.files.length,
        parsed: scan.staticAnalysis.statistics.parsed,
        ...scan.graphSummary,
        findings: scan.diagnostics.findings.length,
        ruleIds,
        indicators: human.split("\n").filter((line) => line.startsWith("  [")),
        elapsedMs: scan.durationMs,
      }),
    );
  }
} finally {
  await rm(temporary, { recursive: true, force: true });
}
