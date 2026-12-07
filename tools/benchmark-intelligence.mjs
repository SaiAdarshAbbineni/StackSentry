import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import {
  discoverRepository,
  profileRepository,
  scanRepository,
} from "../packages/core/dist/index.js";
import {
  ArchitectureGraph,
  dependencyCycles,
} from "../packages/graph/dist/index.js";

const samples = [
  { name: "100 files", files: 100 },
  { name: "1,000 chained files", files: 1_000, chain: true },
  { name: "10,000 files", files: 10_000 },
  { name: "40 nested levels", files: 100, depth: 40 },
  { name: "100 files and 10,000 ignored", files: 100, ignored: 10_000 },
];

const temporary = await mkdtemp(
  join(await realpath(tmpdir()), "stacksentry-benchmark-"),
);
try {
  console.log(
    JSON.stringify({
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      cpu: cpus()[0]?.model,
    }),
  );
  for (const [index, sample] of samples.entries()) {
    const root = join(temporary, String(index));
    const directory = join(
      root,
      ...Array.from({ length: sample.depth ?? 0 }, () => "d"),
    );
    await mkdir(directory, { recursive: true });
    for (let file = 0; file < sample.files; file++) {
      await writeFile(
        join(directory, `file-${file}.ts`),
        sample.chain && file < sample.files - 1
          ? `import "./file-${file + 1}.js";\nexport const sample = 1;\n`
          : "export const sample = 1;\n",
      );
    }
    if (sample.ignored) {
      const ignored = join(root, "node_modules");
      await mkdir(ignored);
      for (let file = 0; file < sample.ignored; file++) {
        await writeFile(join(ignored, `file-${file}.js`), "");
      }
    }
    const start = performance.now();
    const discovery = await discoverRepository(root);
    const discoveryMs = performance.now() - start;
    const profileStart = performance.now();
    const profile = await profileRepository(root);
    const profileMs = performance.now() - profileStart;
    if (
      discovery.status !== "completed" ||
      profile.status !== "completed" ||
      profile.files.length !== sample.files
    ) {
      throw new Error(
        "Benchmark inventory did not match its generated fixture.",
      );
    }
    const report = await scanRepository(root);
    if (
      !report.graph ||
      report.status === "failed" ||
      report.status === "cancelled"
    ) {
      throw new Error("Benchmark scan failed to produce a graph.");
    }
    const graph = new ArchitectureGraph(report.graph);
    const cycleStart = performance.now();
    dependencyCycles(graph, { nodeKinds: ["MODULE"] });
    const cycleMs = performance.now() - cycleStart;
    console.log(
      JSON.stringify({
        workload: sample.name,
        files: profile.files.length,
        directories: discovery.statistics.directoriesVisited,
        ignoredDirectories: discovery.statistics.ignored.directories,
        discoveryMs: Number(discoveryMs.toFixed(1)),
        profileMs: Number(profileMs.toFixed(1)),
        scanStatus: report.status,
        parsed: report.staticAnalysis?.statistics.parsed,
        stages: Object.fromEntries(
          report.stages.map(({ stage, durationMs }) => [stage, durationMs]),
        ),
        cycleMs: Number(cycleMs.toFixed(1)),
        scanMs: report.durationMs,
        processPeakRssKiB: process.resourceUsage().maxRSS,
      }),
    );
  }
} finally {
  await rm(temporary, { recursive: true, force: true });
}
