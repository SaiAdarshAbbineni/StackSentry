import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ScanStorage } from "@stacksentry/storage";
import type { ScanSnapshot } from "@stacksentry/storage";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ScanScheduler } from "../src/index.js";
import type { JobEvent, WorkerTask } from "../src/index.js";

class ControlledWorker extends EventEmitter {
  cancelled = false;
  constructor(readonly task: WorkerTask) {
    super();
  }
  postMessage(): void {
    this.cancelled = true;
  }
  terminate(): Promise<number> {
    this.emit("exit", 1);
    return Promise.resolve(1);
  }
  result(status: ScanSnapshot["report"]["status"] = "completed"): void {
    this.emit("message", {
      type: "result",
      snapshot: {
        schemaVersion: 1,
        report: { status },
        graph: null,
        evidence: [],
        findings: [],
      },
    });
    this.emit("exit", 0);
  }
}

let root: string;
let store: ScanStorage;
let filename: string;
let scheduler: ScanScheduler | undefined;
let workers: ControlledWorker[];
let repositories: string[];

beforeEach(() => {
  root = mkdtempSync(join(realpathSync.native(tmpdir()), "stacksentry-jobs-"));
  filename = join(root, "data", "history.sqlite");
  store = new ScanStorage({ filename });
  workers = [];
  repositories = [0, 1, 2, 3].map((index) => {
    const directory = join(root, "repository-" + String(index));
    mkdirSync(directory);
    return store.registerRepository(directory).id;
  });
});

afterEach(async () => {
  if (scheduler) {
    const stopped = scheduler.stop();
    for (const worker of workers) await worker.terminate();
    await stopped;
    scheduler = undefined;
  }
  vi.useRealTimers();
  store.close();
  rmSync(root, { recursive: true, force: true });
});

function start(concurrency = 1, maxQueued = 2) {
  scheduler = new ScanScheduler(store, {
    concurrency,
    maxQueued,
    timeoutMs: 50,
    cancellationGraceMs: 5,
    spawn: (task) => {
      const worker = new ControlledWorker(task);
      workers.push(worker);
      return worker;
    },
  });
  return scheduler;
}

test("revalidates queued repository authorization before starting a worker", () => {
  const queued = store.createScan(repositories[0] ?? "");
  const spawn = vi.fn(() => {
    throw new Error("Unauthorized worker must not start");
  });
  scheduler = new ScanScheduler(store, { spawn, authorizeRoot: () => false });
  expect(spawn).not.toHaveBeenCalled();
  expect(store.getScan(queued.id)).toMatchObject({
    status: "FAILED",
    failureCode: "PATH_DENIED",
  });
});

test("claims jobs in FIFO order, enforces concurrency and emits sanitized progress", () => {
  vi.useFakeTimers();
  const jobs = start(2, 1);
  const events: JobEvent[] = [];
  const unsubscribe = jobs.subscribe((event) => events.push(event));
  const [a = "", b = "", c = "", d = ""] = repositories;
  const first = jobs.submit(a, { maxFiles: 9 });
  const second = jobs.submit(b);
  const third = jobs.submit(c);
  expect(() => jobs.submit(a)).toThrow("active scan");
  expect(() => jobs.submit(d)).toThrow("queue is full");
  expect(workers).toHaveLength(2);
  expect(workers[0]?.task.configuration.maxFiles).toBe(9);
  workers[0]?.emit("message", {
    type: "progress",
    progress: { type: "STAGE_STARTED", stage: "discovery", raw: "private" },
  });
  workers[0]?.result();
  expect(store.getScan(first.id)?.status).toBe("COMPLETED");
  expect(store.getScan(third.id)?.status).toBe("RUNNING");
  workers[1]?.result("partial");
  workers[2]?.result();
  expect(store.getScan(second.id)?.status).toBe("PARTIAL");
  expect(events.find(({ progress }) => progress)?.progress).toEqual({
    type: "STAGE_STARTED",
    stage: "discovery",
  });
  unsubscribe();
});

test("cancels queued and running scans and never persists a late successful result", () => {
  vi.useFakeTimers();
  const jobs = start();
  const [a = "", b = ""] = repositories;
  const running = jobs.submit(a);
  const queued = jobs.submit(b);
  expect(jobs.cancel(queued.id)).toBe(true);
  expect(jobs.cancel(running.id)).toBe(true);
  expect(workers[0]?.cancelled).toBe(true);
  workers[0]?.result();
  expect(store.getScan(running.id)?.status).toBe("CANCELLED");
  expect(store.getSnapshot(running.id)).toBeNull();
  expect(store.getScan(queued.id)?.status).toBe("CANCELLED");
  expect(store.getAttempts(queued.id)).toEqual([]);
});

test("handles deadlines, invalid protocol messages, and unexpected worker exits", async () => {
  vi.useFakeTimers();
  const jobs = start();
  const [a = "", b = "", c = ""] = repositories;
  const timed = jobs.submit(a);
  await vi.advanceTimersByTimeAsync(55);
  expect(store.getScan(timed.id)).toMatchObject({
    status: "FAILED",
    failureCode: "TIMEOUT",
  });
  const bad = jobs.submit(b);
  workers[1]?.emit("message", { type: "result", snapshot: {} });
  expect(store.getScan(bad.id)).toMatchObject({
    status: "FAILED",
    failureCode: "WORKER_PROTOCOL",
  });
  const crashed = jobs.submit(c);
  workers[2]?.emit("exit", 1);
  expect(store.getScan(crashed.id)).toMatchObject({
    status: "FAILED",
    failureCode: "WORKER_EXIT",
  });
});

test("recovers interrupted jobs, rejects a competing coordinator and leaves queued work on stop", async () => {
  vi.useFakeTimers();
  const [a = "", b = "", c = ""] = repositories;
  const abandoned = store.createScan(a);
  store.claimNextScan();
  const queued = store.createScan(b);
  const jobs = start();
  const competitor = new ScanStorage({ filename });
  try {
    expect(() => new ScanScheduler(competitor)).toThrow("already owns");
    expect(store.getScan(abandoned.id)?.status).toBe("INTERRUPTED");
    expect(store.getScan(queued.id)?.status).toBe("RUNNING");
    const later = jobs.submit(c);
    const stopped = jobs.stop();
    expect(workers[0]?.cancelled).toBe(true);
    workers[0]?.result();
    await stopped;
    expect(store.getScan(queued.id)?.status).toBe("CANCELLED");
    expect(store.getScan(later.id)?.status).toBe("QUEUED");
    expect(() => jobs.submit(c)).toThrow("unavailable");
  } finally {
    competitor.close();
  }
});

test("a recovered queued job uses the registered native root after SQLite reopen", () => {
  const queued = store.createScan(repositories[2] ?? "");
  store.close();
  store = new ScanStorage({ filename });
  start();
  expect(workers).toHaveLength(1);
  expect(workers[0]?.task).toMatchObject({
    root: realpathSync.native(join(root, "repository-2")),
  });
  expect(store.getScan(queued.id)?.status).toBe("RUNNING");
  workers[0]?.result();
});

test("reports bounded queue pressure and counts each durable outcome once", () => {
  vi.useFakeTimers();
  const jobs = start(1, 1);
  const [a = "", b = "", c = ""] = repositories;
  jobs.submit(a);
  const second = jobs.submit(b);
  expect(() => jobs.submit(c)).toThrow();
  expect(jobs.metrics()).toMatchObject({
    version: 1,
    submitted: 2,
    capacityRejected: 1,
    active: 1,
  });
  expect(jobs.cancel(second.id)).toBe(true);
  expect(jobs.cancel(second.id)).toBe(false);
  workers[0]?.emit("exit", 1);
  jobs.submit(c);
  workers[1]?.result();
  expect(jobs.metrics()).toMatchObject({
    active: 0,
    cancelled: 1,
    failed: 1,
    completed: 1,
    failureCodes: { WORKER_EXIT: 1 },
  });
  expect(JSON.stringify(jobs.metrics())).not.toContain(root);
});
