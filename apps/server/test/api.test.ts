import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ScanScheduler } from "@stacksentry/jobs";
import { ScanStorage } from "@stacksentry/storage";
import type { ScanSnapshot } from "@stacksentry/storage";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createLocalApi } from "../src/index.js";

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
  sandbox = mkdtempSync(join(realpathSync(tmpdir()), "stacksentry-api-"));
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
