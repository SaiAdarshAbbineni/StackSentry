import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ScanScheduler } from "@stacksentry/jobs";
import { createMockProvider } from "@stacksentry/investigation";
import { ScanStorage } from "@stacksentry/storage";
import type { ScanSnapshot } from "@stacksentry/storage";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createLocalApi } from "../src/index.js";
import { RepositoryMonitoring } from "../src/monitoring.js";

let sandbox: string;
let root: string;
let storage: ScanStorage;
let app: ReturnType<typeof createLocalApi>;
let token: string;
let workers: TestWorker[];

class TestWorker extends EventEmitter {
  postMessage(): void {}
  terminate(): Promise<number> {
    this.emit("exit", 1);
    return Promise.resolve(1);
  }
  complete(): void {
    this.emit("message", { type: "result", snapshot });
    this.emit("exit", 0);
  }
}

const snapshot: ScanSnapshot = {
  schemaVersion: 1,
  report: { status: "completed", durationMs: 1 },
  graph: {
    schemaVersion: 1,
    status: "completed",
    warnings: [],
    nodes: [
      { id: "a", kind: "MODULE", properties: { label: "a" } },
      { id: "b", kind: "MODULE", properties: { label: "b" } },
    ],
    edges: [
      {
        id: "a-b",
        kind: "IMPORTS",
        from: "a",
        to: "b",
        basis: "inferred",
        typeOnly: false,
        evidence: ["source"],
      },
    ],
  },
  findings: [
    {
      id: "finding",
      entities: ["a"],
      evidence: ["source"],
      severity: "warning",
      certainty: "supported",
    },
  ],
  evidence: [{ id: "source", kind: "source", source: { file: "index.ts" } }],
};

beforeEach(() => {
  // Resolve the trusted OS temp parent with the same native resolver as discovery.
  sandbox = mkdtempSync(
    join(realpathSync.native(tmpdir()), "stacksentry-api-"),
  );
  root = join(sandbox, "repository");
  mkdirSync(root);
  storage = new ScanStorage({
    filename: join(sandbox, "private", "history.sqlite"),
  });
  workers = [];
  token = randomBytes(32).toString("hex");
  const jobs = new ScanScheduler(storage, {
    cancellationGraceMs: 5,
    spawn: () => {
      const worker = new TestWorker();
      workers.push(worker);
      return worker;
    },
  });
  app = createLocalApi({ storage, jobs, token, allowedRoots: [root], port: 0 });
});

afterEach(async () => {
  for (const worker of workers) await worker.terminate();
  await app.close();
  storage.close();
  rmSync(sandbox, { recursive: true, force: true });
});

const api = "/api/v1";
function headers(extra: Record<string, string> = {}) {
  return { host: "127.0.0.1:0", authorization: "Bearer " + token, ...extra };
}

test("repository registration rejects an ancestor junction or symlink", async () => {
  const alias = join(sandbox, "repository-alias");
  mkdirSync(join(root, "nested"));
  symlinkSync(root, alias, process.platform === "win32" ? "junction" : "dir");
  expect(() => storage.registerRepository(join(alias, "nested"))).toThrow(
    "Repository path resolves through an alias.",
  );
  const registered = await app.inject({
    method: "POST",
    url: api + "/repositories",
    headers: headers(),
    payload: { root: join(alias, "nested") },
  });
  expect(registered.statusCode).toBe(403);
  expect(storage.registerRepository(join(root, "nested")).root).toBe(
    realpathSync.native(join(root, "nested")),
  );
});

test("investigations default to disabled and external calls need authenticated scan-scoped approval", async () => {
  const providers = () =>
    app.inject({ url: api + "/ai/providers", headers: headers() });
  expect((await providers()).json()).toEqual({
    schemaVersion: 1,
    providers: [],
  });
  const repo = storage.registerRepository(root);
  const job = storage.createScan(repo.id);
  storage.claimNextScan();
  storage.finishScan(job.id, "COMPLETED", snapshot);
  const oldRoot = join(sandbox, "previously-authorized");
  mkdirSync(oldRoot);
  const oldRepo = storage.registerRepository(oldRoot);
  const oldJob = storage.createScan(oldRepo.id);
  storage.claimNextScan();
  storage.finishScan(oldJob.id, "COMPLETED", snapshot);
  await app.close();
  const complete = vi.fn().mockResolvedValue({
    text: JSON.stringify({
      status: "answered",
      claims: [
        {
          kind: "observation",
          text: "The scan contains static evidence.",
          citations: ["R1"],
        },
      ],
    }),
  });
  app = createLocalApi({
    storage,
    jobs: new ScanScheduler(storage),
    token,
    allowedRoots: [root],
    port: 0,
    investigationProvider: {
      ...createMockProvider(complete),
      processing: "external",
      destination: "https://provider.example/chat/completions",
    },
  });
  const payload = {
    scanId: job.id,
    category: "overview",
    question: "Explain this architecture.",
  };
  const call = (route: string, body: object, authorized = true) =>
    app.inject({
      url: api + "/ai/" + route,
      method: "POST",
      headers: authorized ? headers() : { host: "127.0.0.1:0" },
      payload: body,
    });
  expect((await call("disclosure-preview", payload, false)).statusCode).toBe(
    401,
  );
  expect((await call("investigations", payload)).statusCode).toBe(403);
  expect(
    (await call("disclosure-preview", { ...payload, scanId: oldJob.id }))
      .statusCode,
  ).toBe(403);
  const baseline = storage.createScan(repo.id);
  storage.claimNextScan();
  storage.finishScan(baseline.id, "COMPLETED", snapshot);
  const pair = { ...payload, comparisonScanId: baseline.id };
  expect(
    (
      await call("disclosure-preview", {
        ...payload,
        comparisonScanId: oldJob.id,
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (await call("disclosure-preview", { ...payload, comparisonScanId: job.id }))
      .statusCode,
  ).toBe(409);
  const comparison = await call("disclosure-preview", pair);
  expect(comparison.statusCode).toBe(200);
  const disclosure = comparison.json<{
    questionAndEvidence: string;
    fingerprint: string;
  }>();
  expect(disclosure.questionAndEvidence).toContain("snapshot-comparison");
  expect(disclosure.questionAndEvidence).not.toContain(baseline.id);
  expect(
    (
      await call("investigations", {
        ...payload,
        disclosure: disclosure.fingerprint,
      })
    ).statusCode,
  ).toBe(403);
  const preview = await call("disclosure-preview", payload);
  expect(preview.statusCode).toBe(200);
  const { fingerprint } = preview.json<{ fingerprint: string }>();
  expect(complete).not.toHaveBeenCalled();
  expect(
    (
      await call("investigations", {
        ...payload,
        question: "Different question",
        disclosure: fingerprint,
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (
      await call("investigations", {
        ...payload,
        nodeId: "different-scan-node",
        disclosure: fingerprint,
      })
    ).statusCode,
  ).toBe(400);
  const accepted = await call("investigations", {
    ...payload,
    disclosure: fingerprint,
  });
  expect(accepted.statusCode).toBe(202);
  expect(
    (await call("investigations", { ...payload, disclosure: fingerprint }))
      .statusCode,
  ).toBe(403);
  const location =
    api + "/ai/investigations/" + accepted.json<{ id: string }>().id;
  const done = await app.inject({ url: location, headers: headers() });
  expect(done.json()).toMatchObject({
    state: "completed",
    telemetry: {
      provider: "mock",
      model: "fixture",
      toolCalls: 0,
      durationMs: expect.any(Number) as number,
    },
    result: { status: "answered", scanId: job.id },
  });
  expect(complete).toHaveBeenCalledTimes(1);
  const conversationId = accepted.json<{ conversationId: string }>()
    .conversationId;
  const continued = {
    ...payload,
    conversationId,
    question: "What should I inspect next?",
  };
  expect((await call("investigations", continued)).statusCode).toBe(403);
  const transcript = await call("disclosure-preview", continued);
  expect(
    transcript.json<{ questionAndEvidence: string }>().questionAndEvidence,
  ).toContain(payload.question);
  const next = await call("investigations", {
    ...continued,
    disclosure: transcript.json<{ fingerprint: string }>().fingerprint,
  });
  expect(next.statusCode).toBe(202);
  await vi.waitFor(async () => {
    const id = next.json<{ id: string }>().id;
    expect(
      (
        await app.inject({
          url: api + "/ai/investigations/" + id,
          headers: headers(),
        })
      ).json(),
    ).toMatchObject({ state: "completed" });
  });
  const convo = api + "/ai/conversations/" + conversationId;
  expect(
    (await app.inject({ url: convo, headers: headers() })).json(),
  ).toMatchObject({ turns: 2, scanId: job.id });
  const pairJob = await call("investigations", {
    ...pair,
    disclosure: disclosure.fingerprint,
  });
  expect(pairJob.statusCode).toBe(202);
  const paired = pairJob.json<{ id: string; conversationId: string }>();
  const pairedUrl = api + "/ai/investigations/" + paired.id;
  await vi.waitFor(async () => {
    expect(
      (await app.inject({ url: pairedUrl, headers: headers() })).json(),
    ).toMatchObject({ state: "completed", comparisonScanId: baseline.id });
  });
  expect(
    (
      await call("disclosure-preview", {
        ...payload,
        conversationId: paired.conversationId,
      })
    ).statusCode,
  ).toBe(409);
  storage.deleteScan(baseline.id);
  expect(
    (await app.inject({ url: pairedUrl, headers: headers() })).statusCode,
  ).toBe(404);
  const sameRepoOtherScan = storage.createScan(repo.id);
  storage.claimNextScan();
  storage.finishScan(sameRepoOtherScan.id, "COMPLETED", snapshot);
  expect(
    (
      await call("disclosure-preview", {
        ...continued,
        scanId: sameRepoOtherScan.id,
      })
    ).statusCode,
  ).toBe(409);
  expect(
    (await app.inject({ url: convo, method: "DELETE", headers: headers() }))
      .statusCode,
  ).toBe(204);
  storage.deleteScan(job.id);
  expect(
    (await app.inject({ url: location, headers: headers() })).statusCode,
  ).toBe(404);
});

test("snapshot comparison rejects cross-repository identity and monitoring requires authorization", async () => {
  const nested = join(root, "nested");
  mkdirSync(nested);
  const scans = [root, nested].map((directory) => {
    const repo = storage.registerRepository(directory);
    const job = storage.createScan(repo.id);
    storage.claimNextScan();
    storage.finishScan(job.id, "COMPLETED", snapshot);
    return { repo, job };
  });
  const [a, b] = scans;
  if (!a || !b) throw new Error("Comparison fixture missing.");
  expect(
    (
      await app.inject({
        url: api + "/scans/" + a.job.id + "/compare?target=" + b.job.id,
        headers: headers(),
      })
    ).statusCode,
  ).toBe(409);
  expect(
    (
      await app.inject({
        url: api + "/repositories/" + a.repo.id + "/monitoring/start",
        method: "POST",
        headers: { host: "127.0.0.1:0" },
      })
    ).statusCode,
  ).toBe(401);
});

test("native monitoring coalesces changes during a scan and reconciles after pause", async () => {
  const repo = storage.registerRepository(root);
  const route = "/api/v1/repositories/" + repo.id + "/monitoring";
  const control = (action: string) =>
    app.inject({
      url: route + "/" + action,
      method: "POST",
      headers: headers(),
    });
  expect((await control("start")).statusCode).toBe(200);
  await vi.waitFor(
    async () => {
      const state = await app.inject({ url: route, headers: headers() });
      const readiness = state.json<{
        health: string;
        running: string | null;
        watchIssue?: { phase: string; code: string };
      }>();
      expect(readiness.health, JSON.stringify(readiness.watchIssue)).toBe(
        "healthy",
      );
      expect(typeof readiness.running).toBe("string");
    },
    { timeout: 4000 },
  );
  expect(workers).toHaveLength(1);
  writeFileSync(join(root, "first.ts"), "export const first = 1;");
  writeFileSync(join(root, "second.ts"), "export const second = 2;");
  await vi.waitFor(
    async () => {
      const state = await app.inject({ url: route, headers: headers() });
      expect(state.json()).toMatchObject({ pending: true, stale: true });
    },
    { timeout: 4000 },
  );
  expect(workers).toHaveLength(1);
  workers[0]?.complete();
  await vi.waitFor(() => expect(workers).toHaveLength(2), { timeout: 4000 });
  workers[1]?.complete();
  const paused = await control("pause");
  expect(paused.json()).toMatchObject({ mode: "paused", stale: true });
  writeFileSync(join(root, "third.ts"), "export const third = 3;");
  const resumed = await control("resume");
  expect(resumed.json()).toMatchObject({ mode: "active", reconciling: true });
  await vi.waitFor(() => expect(workers).toHaveLength(3), { timeout: 4000 });
  workers[2]?.complete();
  expect((await control("stop")).json()).toMatchObject({
    mode: "stopped",
    stale: true,
  });
}, 15_000);

test("watcher overflow and errors request bounded reconciliation and close handles", async () => {
  const repo = storage.registerRepository(root);
  await app.close();
  const scheduler = new ScanScheduler(storage, {
    spawn: () => {
      const worker = new TestWorker();
      workers.push(worker);
      return worker;
    },
  });
  let signal:
    ((event: "change" | "rename", name: string | null) => void) | undefined;
  let error: (() => void) | undefined;
  const close = vi.fn();
  vi.useFakeTimers();
  const monitor = new RepositoryMonitoring(
    storage,
    scheduler,
    () => repo,
    (_directory, notify) => {
      signal = notify;
      return {
        close,
        on: (_event, listener) => {
          error = listener;
        },
      };
    },
    () =>
      Promise.resolve({
        directories: new Map([["", undefined]]),
        complete: true,
      }),
  );
  try {
    monitor.start(repo.id);
    await vi.advanceTimersByTimeAsync(0);
    const readiness = monitor.status(repo.id);
    expect(readiness.health).toBe("healthy");
    expect(typeof readiness.running).toBe("string");
    expect(workers).toHaveLength(1);
    workers[0]?.complete();
    for (let i = 0; i < 260; i++) signal?.("change", `file-${i}.ts`);
    expect(monitor.status(repo.id)).toMatchObject({
      reconciling: true,
      pending: true,
    });
    const previousSignal = signal;
    await vi.advanceTimersByTimeAsync(300);
    expect(workers).toHaveLength(2);
    previousSignal?.("change", null);
    expect(monitor.status(repo.id).pending).toBe(false);
    error?.();
    expect(monitor.status(repo.id)).toMatchObject({
      health: "degraded",
      stale: true,
    });
    workers[1]?.complete();
    await vi.advanceTimersByTimeAsync(300);
    expect(workers).toHaveLength(3);
    workers[2]?.complete();
    monitor.stop(repo.id);
    expect(close).toHaveBeenCalled();
    signal?.("change", null);
    expect(monitor.status(repo.id)).toMatchObject({
      mode: "stopped",
      pending: false,
    });
  } finally {
    monitor.close();
    for (const worker of workers) await worker.terminate();
    await scheduler.stop();
    vi.useRealTimers();
  }
}, 15_000);

test("failed watcher registration closes the acquired handle and still submits the authorized initial scan", async () => {
  const repo = storage.registerRepository(root);
  await app.close();
  const close = vi.fn();
  const scheduler = new ScanScheduler(storage, {
    spawn: () => {
      const worker = new TestWorker();
      workers.push(worker);
      return worker;
    },
  });
  const monitor = new RepositoryMonitoring(
    storage,
    scheduler,
    () => repo,
    () => ({
      close,
      on() {
        throw new Error("Fixture registration failure.");
      },
    }),
    () =>
      Promise.resolve({
        directories: new Map([["", undefined]]),
        complete: true,
      }),
  );
  try {
    monitor.start(repo.id);
    await Promise.resolve();
    expect(close).toHaveBeenCalledOnce();
    const readiness = monitor.status(repo.id);
    expect(readiness).toMatchObject({
      health: "degraded",
      stale: true,
      watchIssue: { phase: "register-watch", code: "UNAVAILABLE" },
    });
    expect(typeof readiness.running).toBe("string");
    expect(workers).toHaveLength(1);
  } finally {
    monitor.close();
    for (const worker of workers) await worker.terminate();
    await scheduler.stop();
  }
});

test("a failed child watch keeps the verified root watcher active and identifies the failure without exposing paths", async () => {
  const repo = storage.registerRepository(root);
  const child = join(root, "child");
  mkdirSync(child);
  await app.close();
  const scheduler = new ScanScheduler(storage, {
    spawn: () => {
      const worker = new TestWorker();
      workers.push(worker);
      return worker;
    },
  });
  const rootClose = vi.fn();
  let notifyRoot: ((event: "change", name: string) => void) | undefined;
  const monitor = new RepositoryMonitoring(
    storage,
    scheduler,
    () => repo,
    (path, notify) => {
      if (path === child)
        throw Object.assign(new Error("Private path " + child), {
          code: "EPERM",
        });
      notifyRoot = notify;
      return { close: rootClose, on() {} };
    },
    () =>
      Promise.resolve({
        directories: new Map([
          ["", undefined],
          ["child", undefined],
        ]),
        complete: true,
      }),
  );
  try {
    monitor.start(repo.id);
    await Promise.resolve();
    expect(monitor.status(repo.id)).toMatchObject({
      health: "degraded",
      pending: false,
      watchIssue: { phase: "register-watch", code: "EPERM" },
    });
    expect(JSON.stringify(monitor.status(repo.id))).not.toContain(
      "Private path",
    );
    expect(rootClose).not.toHaveBeenCalled();
    expect(workers).toHaveLength(1);
    notifyRoot?.("change", "entry.ts");
    expect(monitor.status(repo.id).pending).toBe(true);
  } finally {
    monitor.close();
    for (const worker of workers) await worker.terminate();
    await scheduler.stop();
  }
  expect(rootClose).toHaveBeenCalledOnce();
});

test("running investigations can be cancelled and cannot persist a late answer", async () => {
  const repo = storage.registerRepository(root);
  const job = storage.createScan(repo.id);
  storage.claimNextScan();
  storage.finishScan(job.id, "COMPLETED", snapshot);
  await app.close();
  let observed: AbortSignal | undefined;
  app = createLocalApi({
    storage,
    jobs: new ScanScheduler(storage),
    token,
    allowedRoots: [root],
    port: 0,
    investigationProvider: createMockProvider((_input, signal) => {
      observed = signal;
      return new Promise((resolve) => {
        signal.addEventListener("abort", () => resolve({ text: "{}" }), {
          once: true,
        });
      });
    }),
  });
  const accepted = await app.inject({
    url: api + "/ai/investigations",
    method: "POST",
    headers: headers(),
    payload: {
      scanId: job.id,
      category: "overview",
      question: "Explain this architecture.",
    },
  });
  expect(accepted.statusCode).toBe(202);
  const location =
    api + "/ai/investigations/" + accepted.json<{ id: string }>().id;
  const cancelled = await app.inject({
    url: location + "/cancel",
    method: "POST",
    headers: headers(),
  });
  expect(cancelled.json()).toMatchObject({ state: "cancelled" });
  expect(observed?.aborted).toBe(true);
  expect(
    (await app.inject({ url: location, headers: headers() })).json(),
  ).not.toHaveProperty("result");
});

test("rejects untrusted Host, Origin, missing credentials, unauthorized paths, and malformed requests", async () => {
  expect(
    (
      await app.inject({
        url: api + "/health",
        headers: { host: "127.0.0.1:0" },
      })
    ).statusCode,
  ).toBe(200);
  expect(
    (
      await app.inject({
        url: api + "/scans",
        headers: { host: "127.0.0.1:0" },
      })
    ).statusCode,
  ).toBe(401);
  expect(
    (
      await app.inject({
        url: api + "/scans",
        headers: headers({ host: "example.test" }),
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (
      await app.inject({
        url: api + "/scans",
        headers: headers({ origin: "https://example.test" }),
      })
    ).statusCode,
  ).toBe(403);
  const register = (payload: object) =>
    app.inject({
      method: "POST",
      url: api + "/repositories",
      headers: headers(),
      payload,
    });
  expect((await register({ root: sandbox })).statusCode).toBe(403);
  expect((await register({ root, extra: true })).statusCode).toBe(400);
  expect((await register({ root: "a".repeat(20_000) })).statusCode).toBe(413);
  expect(
    (
      await app.inject({
        url: api + "/repositories?limit=101",
        headers: headers(),
      })
    ).statusCode,
  ).toBe(400);
});

test("submits asynchronous scans and serves bounded graph, findings, history, and cancellation", async () => {
  const registration = await app.inject({
    method: "POST",
    url: api + "/repositories",
    headers: headers(),
    payload: { root },
  });
  expect(registration.statusCode).toBe(201);
  const repositoryId = registration.json<{ id: string }>().id;
  const submit = () =>
    app.inject({
      method: "POST",
      url: api + "/scans",
      headers: headers(),
      payload: { repositoryId },
    });
  const accepted = await submit();
  expect(accepted.statusCode).toBe(202);
  const job = accepted.json<{ id: string; status: string }>();
  expect(job.status).toBe("QUEUED");
  expect(storage.getScan(job.id)?.status).toBe("RUNNING");
  expect((await submit()).statusCode).toBe(409);
  workers[0]?.complete();
  const path = api + "/scans/" + job.id;
  const graph = await app.inject({
    url: path + "/graph?limit=1",
    headers: headers(),
  });
  expect(graph.json<unknown>()).toMatchObject({
    truncated: true,
    totals: { nodes: 2, edges: 1 },
  });
  const findings = await app.inject({
    url: path + "/findings?severity=warning",
    headers: headers(),
  });
  expect(findings.json<unknown>()).toMatchObject({
    total: 1,
    evidence: [{ id: "source" }],
  });
  const dep = await app.inject({
    url: path + "/nodes/a/dependencies",
    headers: headers(),
  });
  expect(dep.json<unknown>()).toMatchObject({ edges: [{ to: "b" }] });
  const transitive = await app.inject({
    url: path + "/nodes/a/transitive",
    headers: headers(),
  });
  expect(transitive.json<unknown>()).toMatchObject({
    dependencies: [{ id: "b", distance: 1 }],
    dependents: [],
    truncated: false,
  });
  const cycles = await app.inject({
    url: path + "/nodes/a/cycles",
    headers: headers(),
  });
  expect(cycles.json<unknown>()).toEqual({ items: [], truncated: false });
  const impacted = await app.inject({
    url: path + "/nodes/b/impact",
    headers: headers(),
  });
  expect(impacted.json<unknown>()).toMatchObject({
    affected: [{ id: "a", distance: 1 }],
  });
  const history = await app.inject({
    url: api + "/scans?limit=1",
    headers: headers(),
  });
  expect(history.json<unknown>()).toMatchObject({
    items: [{ status: "COMPLETED" }],
    nextBefore: 1,
  });
  const next = (await submit()).json<{ id: string }>();
  expect(
    (
      await app.inject({
        method: "POST",
        url: api + "/scans/" + next.id + "/cancel",
        headers: headers(),
      })
    ).statusCode,
  ).toBe(202);
  workers[1]?.complete();
  expect(storage.getScan(next.id)?.status).toBe("CANCELLED");
});

test("streams initial durable state and a terminal event over real loopback HTTP", async () => {
  const repository = storage.registerRepository(root);
  await app.listen({ port: 0, host: "127.0.0.1" });
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("Test requires a loopback address.");
  const base = "http://127.0.0.1:" + String(address.port) + api;
  const auth = { authorization: "Bearer " + token };
  const accepted = await fetch(base + "/scans", {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ repositoryId: repository.id }),
  });
  expect(accepted.status).toBe(202);
  const job: unknown = await accepted.json();
  if (
    !job ||
    typeof job !== "object" ||
    !("id" in job) ||
    typeof job.id !== "string"
  )
    throw new Error("Invalid job fixture.");
  const response = await fetch(base + "/scans/" + job.id + "/events", {
    headers: auth,
    signal: AbortSignal.timeout(5_000),
  });
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  workers[0]?.complete();
  const stream = await response.text();
  expect(stream).toContain("event: scan.snapshot");
  expect(stream).toContain("event: scan.completed");
});

test("runtime imports reauthorize after loading and never restore a deleted session", async () => {
  const repo = storage.registerRepository(root);
  const scan = storage.createScan(repo.id);
  storage.claimNextScan();
  storage.finishScan(scan.id, "COMPLETED", {
    ...snapshot,
    system: {
      schemaVersion: 1,
      status: "completed",
      sources: [],
      findings: [],
      entities: [],
      relationships: [],
      infrastructure: { deployments: [] },
    },
  });
  const now = Date.now();
  const base = api + "/runtime/" + scan.id + "/sessions";
  const created = await app.inject({
    method: "POST",
    url: base,
    headers: headers(),
    payload: {
      schemaVersion: 1,
      consent: true,
      synthetic: true,
      scanId: scan.id,
      repositoryId: repo.id,
      start: now - 1000,
      end: now,
      expiresAt: now + 60000,
      thresholdMs: null,
      allowed: null,
      instances: ["alpha", "beta"].map((id) => ({
        id,
        service: null,
        started: now - 2000,
      })),
    },
  });
  expect(created.statusCode).toBe(201);
  const { id } = created.json<{ id: string }>();
  const url = base + "/" + id;
  const send = () =>
    app.inject({
      method: "POST",
      url: url + "/batches",
      headers: headers(),
      payload: {
        schemaVersion: 1,
        batchId: "first",
        consent: true,
        coverage: { sampling: null, dropped: 0, gaps: [] },
        events: [
          {
            id: "sample",
            traceId: "aa",
            spanId: "bb",
            from: "alpha",
            to: "beta",
            method: "GET",
            route: "/status",
            port: 7000,
            status: 503,
            start: now - 500,
            end: now - 50,
          },
        ],
      },
    });
  const read = storage.readRuntime.bind(storage);
  const original = read(scan.id, id);
  const hook = vi.spyOn(storage, "readRuntime");
  try {
    hook.mockImplementationOnce(() => {
      renameSync(root, root + ".moved");
      return original;
    });
    expect((await send()).statusCode).toBe(403);
    renameSync(root + ".moved", root);
    expect(read(scan.id, id)).toBe(original);
    expect((await send()).statusCode).toBe(200);
    const stats = await app.inject({ url, headers: headers() });
    expect(stats.json<unknown>()).toMatchObject({ revision: 1, events: 1 });
    hook.mockImplementationOnce(() => {
      storage.deleteRuntime(scan.id, id);
      return original;
    });
    expect((await send()).statusCode).toBe(409);
    expect(read(scan.id, id)).toBeUndefined();
  } finally {
    hook.mockRestore();
  }
});

test("advanced pages and remediation state stay within the authorized snapshot", async () => {
  const repo = storage.registerRepository(root),
    scan = storage.createScan(repo.id);
  storage.claimNextScan();
  const row = {
    kind: "metric",
    file: "index.ts",
    line: 1,
    column: 1,
    label: "Module degree",
    target: "In 0",
    reason: "Static",
    state: "RESOLVED",
  };
  storage.finishScan(scan.id, "COMPLETED", {
    ...snapshot,
    system: {
      schemaVersion: 1,
      status: "partial",
      entities: [],
      relationships: [],
      sources: [],
      findings: [],
      infrastructure: {},
      advanced: {
        schemaVersion: 1,
        partial: true,
        rows: [row, { ...row, file: "other.ts" }],
      },
    },
  });
  const prefix = api + "/scans/" + scan.id;
  const url = prefix + "/system/advanced";
  for (const path of [url, prefix + "/remediation"]) {
    expect(
      (await app.inject({ url: path, headers: { host: "127.0.0.1:0" } }))
        .statusCode,
    ).toBe(401);
  }
  expect(
    (await app.inject({ url: url + "?limit=51", headers: headers() }))
      .statusCode,
  ).toBe(400);
  expect(
    (
      await app.inject({
        url: url + "?kind=metric&limit=1",
        headers: headers(),
      })
    ).json<unknown>(),
  ).toEqual({
    schemaVersion: 1,
    partial: true,
    next: 1,
    total: 2,
    items: [row],
  });
  expect(
    (
      await app.inject({ url: url + "?search=OTHER", headers: headers() })
    ).json<unknown>(),
  ).toMatchObject({ total: 1, next: null });
  const post = (payload: Record<string, unknown>) =>
    app.inject({
      url: prefix + "/remediation",
      method: "POST",
      headers: headers(),
      payload,
    });
  expect(
    (await post({ findingId: "invented", path: "../untrusted" })).statusCode,
  ).toBe(400);
  expect((await post({ findingId: "invented" })).statusCode).toBe(409);
  expect(storage.remediationHistory(scan.id)).toEqual([]);
});

test("scheduler counters require local authorization and expose only aggregates", async () => {
  const url = api + "/operations";
  expect(
    (await app.inject({ url, headers: { host: "127.0.0.1:0" } })).statusCode,
  ).toBe(401);
  const result = await app.inject({ url, headers: headers() });
  expect(result.statusCode).toBe(200);
  expect(result.json()).toEqual({
    version: 1,
    active: 0,
    concurrency: 1,
    queueLimit: 32,
    submitted: 0,
    capacityRejected: 0,
    completed: 0,
    partial: 0,
    failed: 0,
    cancelled: 0,
    failureCodes: {},
  });
});
