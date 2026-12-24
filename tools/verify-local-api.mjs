import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createLocalApi } from "../apps/server/dist/index.js";
import { ScanScheduler } from "../packages/jobs/dist/index.js";
import { ScanStorage } from "../packages/storage/dist/index.js";
import fixtures from "./intelligence-fixtures.json" with { type: "json" };

const temp = await mkdtemp(join(await realpath(tmpdir()), "stacksentry-http-"));
const root = join(temp, "fixture");
const filename = join(temp, "data", "history.sqlite");
const token = randomBytes(32).toString("hex");
let storage;
let app;
const duration = (start) => Number((performance.now() - start).toFixed(2));

async function start() {
  storage = new ScanStorage({ filename });
  const jobs = new ScanScheduler(storage);
  app = createLocalApi({ storage, jobs, token, port: 0, allowedRoots: [root] });
  const address = await app.listen({ port: 0, host: "127.0.0.1" });
  return (path, body) =>
    fetch(address + "/api/v1" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        authorization: "Bearer " + token,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20_000),
    });
}

try {
  for (const [path, contents] of Object.entries(fixtures.fullStack)) {
    const file = join(root, ...path.split("/"));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, contents);
  }
  let request = await start();
  const registered = await request("/repositories", { root });
  assert.equal(registered.status, 201);
  const repo = await registered.json();
  let started = performance.now();
  const accepted = await request("/scans", { repositoryId: repo.id });
  const acceptedMs = duration(started);
  assert.equal(accepted.status, 202);
  const scan = await accepted.json();
  assert.equal(scan.status, "QUEUED");
  const path = "/scans/" + scan.id;
  const stream = await request(path + "/events");
  assert.equal(stream.status, 200);
  started = performance.now();
  assert.equal((await request("/health")).status, 200);
  const concurrentHealthMs = duration(started);
  const events = await stream.text();
  assert.match(events, /event: scan\.snapshot/u);
  assert.match(events, /"status":"COMPLETED"/u);
  const state = await (await request(path)).json();
  assert.equal(state.status, "COMPLETED");
  const counters = await (await request("/operations")).json();
  assert.equal(counters.version, 1);
  assert.equal(counters.completed, 1);
  assert.equal(counters.active, 0);
  assert(!JSON.stringify(counters).includes(root));
  started = performance.now();
  const graph = await (await request(path + "/graph?limit=5")).json();
  const graphMs = duration(started);
  assert.equal(graph.truncated, true);
  started = performance.now();
  const findings = await (await request(path + "/findings?limit=2")).json();
  const findingsMs = duration(started);
  assert.equal(findings.items.length, 2);
  assert.equal(findings.total, 3);
  const module = graph.nodes.find((node) => node.kind === "MODULE");
  const graphAll = module
    ? graph
    : await (await request(path + "/graph")).json();
  const focus = graphAll.nodes.find((node) => node.kind === "MODULE");
  assert(focus);
  const nodePath = path + "/nodes/" + encodeURIComponent(focus.id);
  started = performance.now();
  const dependencies = await request(nodePath + "/dependencies");
  assert.equal(dependencies.status, 200);
  await dependencies.json();
  const dependenciesMs = duration(started);
  started = performance.now();
  const impact = await request(nodePath + "/impact");
  const impactMs = duration(started);
  assert.equal(impact.status, 200);
  assert(Array.isArray((await impact.json()).affected));
  await app.close();
  storage.close();
  request = await start();
  started = performance.now();
  const history = await (
    await request("/scans?repositoryId=" + repo.id)
  ).json();
  const historyMs = duration(started);
  assert.equal(history.items[0].id, scan.id);
  assert.equal(history.items[0].status, "COMPLETED");
  assert.equal((await request(path + "/report")).status, 200);
  console.log(
    JSON.stringify({
      status: state.status,
      findings: findings.total,
      graph: graph.totals,
      acceptedMs,
      concurrentHealthMs,
      graphMs,
      findingsMs,
      dependenciesMs,
      impactMs,
      historyMs,
      historyAfterRestart: history.items.length,
    }),
  );
} finally {
  await app?.close();
  storage?.close();
  await rm(temp, { recursive: true, force: true });
}
