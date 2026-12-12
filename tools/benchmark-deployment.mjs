import { cpus, totalmem } from "node:os";
import {
  cp,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ExtractionCache,
  scanRepository,
} from "../packages/core/dist/index.js";

const fixture = fileURLToPath(
  new URL("./fixtures/system-demo/", import.meta.url),
);
const root = await mkdtemp(
  join(await realpath(tmpdir()), "stacksentry-deployment-benchmark-"),
);
const selected = process.argv.includes("--selected");
const samples = { full: [], warm: [] };
try {
  await cp(fixture, root, { recursive: true });
  if (!selected) {
    const config = join(root, "stacksentry.config.json");
    const data = JSON.parse(await readFile(config, "utf8"));
    delete data.deployment;
    await writeFile(config, JSON.stringify(data));
  }
  for (let iteration = 0; iteration < 9; iteration++) {
    const extractionCache = new ExtractionCache();
    for (const mode of ["full", "warm"]) {
      const report = await scanRepository(root, { extractionCache });
      if (
        report.status !== "completed" ||
        report.system?.status !== "completed"
      )
        throw new Error("Expected a completed demonstration scan.");
      samples[mode].push({
        total: report.durationMs,
        source: report.stages.find(({ stage }) => stage === "static-analysis")
          .durationMs,
        graph: report.stages.find(({ stage }) => stage === "graph").durationMs,
        infrastructure: report.system.infrastructure.durationMs,
        systemProjection: report.system.durationMs,
        sourceFiles: report.staticAnalysis.statistics.parsed,
      });
    }
  }
  console.log(
    JSON.stringify({
      node: process.version,
      platform: process.platform,
      cpu: cpus()[0]?.model.trim(),
      memoryGiB: +(totalmem() / 2 ** 30).toFixed(1),
      repetitions: 9,
      status: "completed",
      selected,
      results: Object.fromEntries(
        Object.entries(samples).map(([mode, rows]) => [
          mode,
          Object.fromEntries(
            Object.keys(rows[0]).map((key) => {
              const values = rows.map((row) => row[key]).sort((a, b) => a - b);
              return [
                key,
                {
                  min: +values[0].toFixed(3),
                  median: +values[4].toFixed(3),
                  max: +values[8].toFixed(3),
                },
              ];
            }),
          ),
        ]),
      ),
    }),
  );
} finally {
  await rm(root, { recursive: true, force: true });
}
