import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { cpus, release, totalmem } from "node:os";
import { join } from "node:path";
import {
  ExtractionCache,
  scanRepository,
} from "../packages/core/dist/index.js";
import { ScanScheduler } from "../packages/jobs/dist/index.js";
import { ScanStorage } from "../packages/storage/dist/index.js";

const size = Number(process.argv[2] ?? 100);
const repetitions = Number(process.argv[3] ?? 3);
const production = process.argv[4] === "--worker";
if (
  !Number.isSafeInteger(size) ||
  size < 10 ||
  size > 2000 ||
  !Number.isSafeInteger(repetitions) ||
  repetitions < 1 ||
  repetitions > 8
)
  throw new RangeError("Use 10–2000 source files and 1–8 repetitions.");

const temporary = await mkdtemp(
  join(await realpath(tmpdir()), "stacksentry-incremental-benchmark-"),
);
const observations = new Map();
const source = (index, value = index) =>
  (index > 0
    ? `import { value as previous } from "./item-${index - 1}.js";\n`
    : "") + `export const value = ${index > 0 ? "previous + " : ""}${value};\n`;

function timeStages(report) {
  return Object.fromEntries(
    report.stages.map(({ stage, durationMs }) => [stage, durationMs]),
  );
}

class MeasuredStorage extends ScanStorage {
  finishMs = 0;

  finishScan(...args) {
    const start = performance.now();
    try {
      return super.finishScan(...args);
    } finally {
      this.finishMs = performance.now() - start;
    }
  }
}

async function sample(root, scenario, cache, worker) {
  const started = performance.now();
  let report;
  let firstProgressMs;
  let storageReadMs;
  let storageFinishMs;
  if (worker) {
    const id = await new Promise((resolve, reject) => {
      let scanId;
      const timeout = setTimeout(() => {
        unsubscribe();
        reject(new Error("Production scan timed out."));
      }, 120_000);
      const unsubscribe = worker.jobs.subscribe((event) => {
        // The benchmark submits one job at a time. Capture its ID from the
        // synchronous queue notification before a worker can report progress.
        if (event.status === "QUEUED") scanId ??= event.scanId;
        if (event.scanId !== scanId || event.status === "QUEUED") return;
        if (event.status === "RUNNING") {
          if (event.progress) firstProgressMs ??= performance.now() - started;
          return;
        }
        clearTimeout(timeout);
        unsubscribe();
        if (event.status === "COMPLETED") resolve(scanId);
        else reject(new Error("Production scan ended with " + event.status));
      });
      try {
        worker.jobs.submit(worker.id, {
          mode: scenario === "full" ? "full" : "incremental",
        });
      } catch (error) {
        clearTimeout(timeout);
        unsubscribe();
        reject(error);
      }
    });
    storageFinishMs = worker.storage.finishMs;
    const readStarted = performance.now();
    report = worker.storage.getSnapshot(id)?.report;
    storageReadMs = performance.now() - readStarted;
    if (firstProgressMs === undefined)
      throw new Error("Completed worker did not report scan progress.");
  } else {
    report = await scanRepository(
      root,
      cache ? { extractionCache: cache } : {},
    );
  }
  if (report?.status !== "completed")
    throw new Error(
      `Benchmark required a completed scan (${scenario}: ${report?.status}).`,
    );
  const stage = timeStages(report);
  const stats =
    report.staticAnalysis?.cache ?? report.staticAnalysis?.incremental;
  const wall = performance.now() - started;
  const data = observations.get(scenario) ?? [];
  data.push({
    elapsedMs: report.durationMs,
    wallMs: wall,
    workerAndStorageMs: worker
      ? Math.max(0, wall - report.durationMs)
      : undefined,
    serializationMs: report.serializationMs,
    firstProgressMs,
    storageFinishMs,
    storageReadMs,
    discoveryMs: stage.discovery,
    graphMs: stage.graph,
    diagnosticsMs: stage.diagnostics,
    staticAnalysisMs: stage["static-analysis"],
    staticAnalysisExcludingSourceReadMs:
      stats?.readMs === undefined
        ? undefined
        : Math.max(0, stage["static-analysis"] - stats.readMs),
    fingerprintMs: stats?.fingerprintMs,
    lookupMs: stats?.lookupMs,
    validationMs: stats?.validationMs,
    parseMs: stats?.parseMs,
    readMs: stats?.readMs,
    astMs: stats?.astMs,
    extractionMs: stats?.extractionMs,
    resolutionMs: stats?.resolutionMs,
    cacheWriteMs: stats?.cacheWriteMs,
    rssMiB: process.memoryUsage().rss / (1024 * 1024),
    parsed: report.staticAnalysis?.statistics.parsed,
    reused: stats?.reused,
  });
  observations.set(scenario, data);
}

function summarize(samples) {
  return Object.fromEntries(
    Object.keys(samples[0]).map((key) => {
      const values = samples
        .map((item) => item[key])
        .filter((value) => value !== undefined)
        .sort((a, b) => a - b);
      if (!values.length) return [key, null];
      const halfway = Math.floor(values.length / 2);
      const median =
        values.length % 2
          ? values[halfway]
          : (values[halfway - 1] + values[halfway]) / 2;
      return [
        key,
        {
          median: +median.toFixed(2),
          min: +values[0].toFixed(2),
          max: +values.at(-1).toFixed(2),
        },
      ];
    }),
  );
}

try {
  for (let repeat = 0; repeat < repetitions; repeat++) {
    const root = join(temporary, String(repeat));
    await mkdir(root);
    const write = (path, data) => writeFile(join(root, path), data);
    await write("package.json", '{"name":"stacksentry-benchmark"}');
    for (let index = 0; index < size; index++)
      await write(`item-${index}.ts`, source(index));
    const cache = new ExtractionCache();
    const storage = production
      ? new MeasuredStorage({
          filename: join(temporary, `worker-${repeat}.sqlite`),
        })
      : undefined;
    const jobs = storage && new ScanScheduler(storage);
    const worker =
      storage && jobs
        ? { storage, jobs, id: storage.registerRepository(root).id }
        : undefined;
    const measure = (scenario, target) =>
      sample(root, scenario, target, worker);
    try {
      await measure("full", undefined);
      if (!worker) await measure("cold-incremental", cache);
      await measure("warm-unchanged", cache);
      await write("item-0.ts", source(0, 10_000));
      await measure("single-edit", cache);
      for (let index = 1; index <= 5; index++)
        await write(`item-${index}.ts`, source(index, 20_000 + index));
      await measure("multiple-edits", cache);
      // Swap one file at the upper source count so the addition stays in bounds.
      if (size === 2000) await unlink(join(root, `item-${size - 1}.ts`));
      await write("new-file.ts", "export const added = true;\n");
      await measure("addition", cache);
      await unlink(join(root, "new-file.ts"));
      await measure("deletion", cache);
      await write("package.json", '{"name":"stacksentry-benchmark-edited"}');
      await measure("manifest-edit", cache);
      await write(
        "tsconfig.json",
        '{"compilerOptions":{"baseUrl":".","paths":{"@root/*":["./*"]}}}',
      );
      await measure("tsconfig-edit", cache);
      await write(".gitignore", "item-0.ts\n");
      await measure("gitignore-edit", cache);
    } finally {
      await jobs?.stop();
      storage?.close();
    }
  }
  console.log(
    JSON.stringify({
      sourceFiles: size,
      repetitions,
      status: "completed",
      execution: production ? "worker" : "direct",
      node: process.version,
      platform: process.platform,
      release: release(),
      cpu: cpus()[0]?.model,
      memoryGiB: +(totalmem() / 1024 ** 3).toFixed(1),
      scenarios: Object.fromEntries(
        [...observations].map(([name, samples]) => [name, summarize(samples)]),
      ),
    }),
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}
