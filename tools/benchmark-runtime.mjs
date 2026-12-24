import { performance } from "node:perf_hooks";
import {
  createSession,
  importBatch,
} from "../packages/runtime-intelligence/dist/index.js";
import { runtimeScenario } from "./runtime-scenario.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ScanStorage } from "../packages/storage/dist/index.js";

const root = mkdtempSync(
  join(realpathSync.native(tmpdir()), "stacksentry-runtime-"),
);
let store;
try {
  store = new ScanStorage({ filename: join(root, "history.sqlite") });
  const repo = store.registerRepository(mkdtempSync(join(root, "source-")));
  const scan = store.createScan(repo.id);
  store.claimNextScan();
  store.finishScan(scan.id, "COMPLETED", {
    schemaVersion: 1,
    report: { status: "completed" },
    graph: null,
    evidence: [],
    findings: [],
  });
  for (const total of [1000, 10000, 50000]) {
    const { session, batch } = runtimeScenario();
    let s = createSession(
      { ...session, repositoryId: repo.id, scanId: scan.id, consent: true },
      {
        services: [{ id: "web" }, { id: "api", target: 8000 }],
        links: [["web", "api"]],
      },
    );
    store.saveRuntime(s);
    const timing = { validation: 0, correlation: 0, graph: 0, diagnostics: 0 };
    let dbMs = 0;
    let elapsed = 0;
    for (let offset = 0; offset < total; offset += 5000) {
      const events = Array.from(
        { length: Math.min(5000, total - offset) },
        (_, i) => ({
          ...batch.events[0],
          id: "e" + (offset + i),
          spanId: "s" + (offset + i),
        }),
      );
      const input = { ...batch, consent: true, batchId: "b" + offset, events };
      const start = performance.now();
      s = importBatch(s, input, Date.now(), timing);
      elapsed += performance.now() - start;
      const write = performance.now();
      store.saveRuntime(s);
      dbMs += performance.now() - write;
    }
    assert.equal(s.events.length, total);
    const query = performance.now();
    assert.equal(
      JSON.parse(store.readRuntime(scan.id, s.id)).analysis.graph[0].requests,
      total,
    );
    const queryMs = performance.now() - query;
    const readProjection = performance.now();
    assert.equal(
      JSON.parse(store.readRuntime(scan.id, s.id, true)).eventCount,
      total,
    );
    const projectedMs = performance.now() - readProjection;
    const cleanup = performance.now();
    store.purgeRuntime(s.expiresAt);
    const cleanupMs = performance.now() - cleanup;
    assert.equal(store.readRuntime(scan.id, s.id), undefined);
    console.log(
      JSON.stringify({
        total,
        queryMs,
        projectedMs,
        timing,
        dbMs: Math.round(dbMs * 100) / 100,
        cleanupMs: Math.round(cleanupMs * 100) / 100,
        elapsedMs: Math.round(elapsed * 100) / 100,
        peakRSSKiB: process.resourceUsage().maxRSS,
        bytes: Buffer.byteLength(JSON.stringify(s)),
      }),
    );
  }
} finally {
  store?.close();
  rmSync(root, { recursive: true, force: true });
}
