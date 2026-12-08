import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ScanScheduler } from "../packages/jobs/dist/index.js";
import { ScanStorage } from "../packages/storage/dist/index.js";
import fixtures from "./intelligence-fixtures.json" with { type: "json" };

const workspace = await mkdtemp(
  join(await realpath(tmpdir()), "stacksentry-platform-"),
);
const repository = join(workspace, "fixture");
const filename = join(workspace, "application", "history.sqlite");
const elapsed = (start) => Number((performance.now() - start).toFixed(2));
let storage;
let jobs;
try {
  for (const [path, text] of Object.entries(fixtures.fullStack)) {
    const target = join(repository, ...path.split("/"));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text);
  }
  await writeFile(
    join(repository, "sensitive-endpoint.ts"),
    'fetch("https://example.test/api/fixture-private-marker");',
  );
  const initStart = performance.now();
  storage = new ScanStorage({ filename });
  const initMs = elapsed(initStart);
  const registered = storage.registerRepository(repository);
  jobs = new ScanScheduler(storage);

  async function submit(configuration, repositoryId = registered.id) {
    let expectedId;
    let timer;
    let unsubscribe;
    const start = performance.now();
    let progressEvents = 0;
    try {
      const terminal = await new Promise((resolve, reject) => {
        unsubscribe = jobs.subscribe((event) => {
          if (event.scanId !== expectedId) return;
          if (event.progress) progressEvents++;
          if (event.status !== "QUEUED" && event.status !== "RUNNING")
            resolve(event);
        });
        timer = setTimeout(
          () => reject(new Error("Timed out waiting for terminal scan state.")),
          30_000,
        );
        expectedId = jobs.submit(repositoryId, configuration).id;
      });
      return {
        id: terminal.scanId,
        state: terminal.status,
        durationMs: elapsed(start),
        progressEvents,
      };
    } finally {
      clearTimeout(timer);
      unsubscribe?.();
    }
  }

  const completed = await submit({});
  assert.equal(completed.state, "COMPLETED");
  assert(completed.progressEvents > 0);
  const startRead = performance.now();
  const report = storage.getSnapshot(completed.id);
  const readMs = elapsed(startRead);
  assert(report);
  assert.equal(report.findings.length, 3);
  assert(report.graph.nodes.length > 0);
  assert(!JSON.stringify(report).includes("fixture-private-marker"));

  const observations = (id) =>
    storage.getSnapshot(id)?.report.staticAnalysis?.cache;
  const warm = await submit({ mode: "incremental" });
  const reused = observations(warm.id)?.reused;
  assert(reused > 0);
  assert.deepEqual(storage.getSnapshot(warm.id).graph, report.graph);
  assert.deepEqual(storage.getSnapshot(warm.id).findings, report.findings);
  assert(storage.deleteScan(warm.id));
  const separate = join(workspace, "separate");
  await mkdir(separate);
  await writeFile(
    join(separate, "sensitive-endpoint.ts"),
    'fetch("https://example.test/api/fixture-private-marker");',
  );
  const other = storage.registerRepository(separate);
  const isolated = await submit({ mode: "incremental" }, other.id);
  assert.equal(observations(isolated.id)?.reused, 0);
  assert(storage.deleteRepository(other.id));
  const switched = await submit({ mode: "incremental" });
  assert.equal(observations(switched.id)?.reused, 0);
  assert(storage.deleteScan(switched.id));

  const partial = await submit({ maxFiles: 0 });
  assert.equal(partial.state, "PARTIAL");
  assert.equal(storage.getSnapshot(partial.id)?.report.status, "partial");
  await jobs.stop();
  jobs = undefined;
  const sample = storage.createScan(registered.id);
  assert.equal(storage.claimNextScan()?.id, sample.id);
  const persistenceStart = performance.now();
  storage.finishScan(sample.id, "COMPLETED", report);
  const persistenceMs = elapsed(persistenceStart);
  assert.equal(storage.deleteScan(sample.id), true);
  storage.close();
  const reopenStart = performance.now();
  storage = new ScanStorage({ filename });
  const reopened = storage.listScans({ repositoryId: registered.id });
  const reopenAndHistoryMs = elapsed(reopenStart);
  assert.deepEqual(
    reopened.map(({ status }) => status),
    ["PARTIAL", "COMPLETED"],
  );
  assert.deepEqual(storage.getSnapshot(completed.id), report);
  jobs = new ScanScheduler(storage);
  const restarted = await submit({ mode: "incremental" });
  assert.equal(observations(restarted.id)?.reused, 0);
  assert.deepEqual(storage.getSnapshot(restarted.id).graph, report.graph);
  console.log(
    JSON.stringify({
      platform: process.platform,
      node: process.version,
      initMs,
      readMs,
      persistenceMs,
      snapshotBytes: Buffer.byteLength(JSON.stringify(report)),
      reopenAndHistoryMs,
      completed: {
        durationMs: completed.durationMs,
        progressEvents: completed.progressEvents,
        findings: report.findings.length,
      },
      partial: {
        durationMs: partial.durationMs,
        progressEvents: partial.progressEvents,
      },
      statesAfterReopen: reopened.map(({ status }) => status),
      warmReused: reused,
      isolatedReuse: observations(isolated.id)?.reused ?? 0,
      recoveredReuse: observations(restarted.id)?.reused,
    }),
  );
} finally {
  await jobs?.stop();
  storage?.close();
  await rm(workspace, { recursive: true, force: true });
}
