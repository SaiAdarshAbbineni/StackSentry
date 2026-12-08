import {
  mkdtemp,
  realpath,
  rename,
  rm,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { ExtractionCache, scanRepository } from "../src/index.js";
import type { ScanReport } from "../src/index.js";

function semantics(report: ScanReport) {
  const analysis = report.staticAnalysis;
  return {
    status: report.status,
    stages: report.stages.map(({ stage, status }) => ({ stage, status })),
    modules: analysis?.modules,
    statistics: analysis?.statistics,
    graph: report.graph,
    diagnostics: report.diagnostics,
    evidence: report.evidence,
    warnings: report.warnings,
  };
}

test("warm scans rebuild resolution and stay equivalent through additions, edits, deletions, renames, and configuration changes", async () => {
  const root = await mkdtemp(
    join(await realpath(tmpdir()), "stacksentry-incremental-"),
  );
  const cache = new ExtractionCache();
  const write = (path: string, contents: string) =>
    writeFile(join(root, path), contents);
  async function check() {
    const actual = await scanRepository(root, { extractionCache: cache });
    const fresh = await scanRepository(root);
    expect(actual.status).toBe("completed");
    expect(semantics(actual)).toEqual(semantics(fresh));
    return actual;
  }
  try {
    await write("package.json", '{"name":"first-package"}');
    await write(
      "main.ts",
      'import "./new.js";\nimport "@alias/moved";\nexport const alpha = 1;\n',
    );
    await write("stable.ts", "export const stable = true;\n");
    const date = new Date("2021-01-01T00:00:00Z");
    await utimes(join(root, "main.ts"), date, date);
    expect((await check()).staticAnalysis?.incremental).toMatchObject({
      newlyParsed: 2,
      reused: 0,
    });
    expect((await check()).staticAnalysis?.incremental).toMatchObject({
      newlyParsed: 0,
      reused: 2,
    });
    await write(
      "main.ts",
      'import "./new.js";\nimport "@alias/moved";\nexport const bravo = 2;\n',
    );
    await utimes(join(root, "main.ts"), date, date);
    expect((await check()).staticAnalysis?.incremental).toMatchObject({
      newlyParsed: 1,
      reused: 1,
      misses: { changed: 1 },
    });
    await write("new.ts", "export const target = true;\n");
    const added = await check();
    expect(added.staticAnalysis?.incremental).toMatchObject({
      newlyParsed: 1,
      reused: 2,
    });
    expect(
      added.staticAnalysis?.modules.find(({ path }) => path === "main.ts")
        ?.imports[0]?.resolution.status,
    ).toBe("RESOLVED");
    await unlink(join(root, "new.ts"));
    const removed = await check();
    expect(removed.staticAnalysis?.incremental).toMatchObject({
      removedFromInventory: 1,
      reused: 2,
    });
    expect(
      removed.staticAnalysis?.modules.find(({ path }) => path === "main.ts")
        ?.imports[0]?.resolution.status,
    ).toBe("UNRESOLVED");
    await rename(join(root, "stable.ts"), join(root, "moved.ts"));
    expect((await check()).staticAnalysis?.incremental).toMatchObject({
      removedFromInventory: 1,
      newlyParsed: 1,
      reused: 1,
    });
    await write("package.json", '{"name":"second-package"}');
    expect((await check()).staticAnalysis?.incremental).toMatchObject({
      reused: 2,
    });
    await write(
      "tsconfig.json",
      '{"compilerOptions":{"baseUrl":".","paths":{"@alias/*":["./*"]}}}',
    );
    const configured = await check();
    expect(configured.staticAnalysis?.incremental).toMatchObject({
      reused: 2,
    });
    expect(
      configured.staticAnalysis?.modules.find(({ path }) => path === "main.ts")
        ?.imports[1]?.resolution,
    ).toMatchObject({
      status: "RESOLVED",
      method: "alias",
      target: "moved.ts",
    });
    await write(".gitignore", "moved.ts\n");
    expect((await check()).staticAnalysis?.incremental).toMatchObject({
      removedFromInventory: 1,
      reused: 1,
    });
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("a cache does not share entries across repositories, and an evicted entry is parsed again", async () => {
  const root = await mkdtemp(
    join(await realpath(tmpdir()), "stacksentry-cache-a-"),
  );
  const other = await mkdtemp(
    join(await realpath(tmpdir()), "stacksentry-cache-b-"),
  );
  const extractionCache = new ExtractionCache({ maxEntries: 1 });
  try {
    for (const directory of [root, other]) {
      await writeFile(
        join(directory, "main.ts"),
        "export const same = true;\n",
      );
      expect(
        (await scanRepository(directory, { extractionCache })).staticAnalysis
          ?.incremental,
      ).toMatchObject({ newlyParsed: 1, reused: 0 });
    }
    expect(
      (await scanRepository(root, { extractionCache })).staticAnalysis
        ?.incremental,
    ).toMatchObject({ newlyParsed: 1, reused: 0 });
    expect(
      (
        await scanRepository(root, {
          extractionCache,
          signal: AbortSignal.abort(),
        })
      ).status,
    ).toBe("cancelled");
  } finally {
    await rm(root, { force: true, recursive: true });
    await rm(other, { force: true, recursive: true });
  }
});
