import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  ExtractionCache,
  scanRepository,
} from "../packages/core/dist/index.js";
import { ScanStorage } from "../packages/storage/dist/index.js";
import { projectScan } from "../packages/jobs/dist/projection.js";
for (const count of [100, 1000, 5000, 10000]) {
  const tmp = await mkdtemp(join(await realpath(tmpdir()), "ss-scale-")),
    root = join(tmp, "source");
  const store = new ScanStorage({ filename: join(tmp, "history.sqlite") });
  try {
    await mkdir(root);
    for (let i = 0; i < count; i += 50)
      await Promise.all(
        Array.from({ length: 50 }, (_, k) => {
          const n = i + k;
          return writeFile(
            join(root, n + ".ts"),
            n ? 'export {x} from "./' + (n - 1) + '.js";' : "export const x=1;",
          );
        }),
      );
    await writeFile(
      join(root, "0.ts"),
      'export const x=1; import {x as end} from "./' + (count - 1) + '.js";',
    );
    const repo = store.registerRepository(root),
      extractionCache = new ExtractionCache();
    for (const mode of ["cold", "warm"]) {
      const report = await scanRepository(root, { extractionCache });
      const scan = store.createScan(repo.id);
      store.claimNextScan();
      const projection = projectScan(report);
      const start = performance.now();
      let persisted = true;
      try {
        store.finishScan(
          scan.id,
          report.status === "completed" ? "COMPLETED" : "PARTIAL",
          projection,
        );
      } catch (e) {
        persisted = false;
        console.error(e.code);
      }
      const a = report.staticAnalysis;
      console.log(
        JSON.stringify({
          count,
          mode,
          status: report.status,
          parsed: a?.statistics.parsed,
          reused: a?.incremental?.reused,
          stages: report.stages.map((s) => s.durationMs),
          read: a?.incremental?.readMs,
          parse: a?.incremental?.parseMs,
          resolution: a?.incremental?.resolutionMs,
          system: report.system?.durationMs,
          persist: persisted ? performance.now() - start : null,
          peak: process.resourceUsage().maxRSS,
          total: report.durationMs,
          chain: report.system?.advanced?.rows.find((r) => r.kind === "symbol")
            ?.state,
        }),
      );
    }
  } finally {
    store.close();
    await rm(tmp, { recursive: true, force: true });
  }
}
