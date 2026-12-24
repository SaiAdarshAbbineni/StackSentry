import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ScanStorage } from "../src/index.js";
import type { ScanSnapshot, StorageOptions } from "../src/index.js";
import { applyMigrations, migrations } from "../src/migrations.js";

let root: string;
let database: string;
let source: string;
const opened: ScanStorage[] = [];

function open(options: StorageOptions = {}): ScanStorage {
  const store = new ScanStorage({ filename: database, ...options });
  opened.push(store);
  return store;
}

const snapshot: ScanSnapshot = {
  schemaVersion: 1,
  report: { status: "completed", durationMs: 12 },
  graph: {
    nodes: [
      { id: "a", kind: "MODULE" },
      { id: "b", kind: "MODULE" },
    ],
    edges: [{ id: "edge", from: "a", to: "b", evidence: ["line"] }],
  },
  findings: [{ id: "finding", entities: ["a"], evidence: ["line"] }],
  evidence: [{ id: "line", file: "src/example.ts" }],
};

beforeEach(() => {
  root = mkdtempSync(
    join(realpathSync.native(tmpdir()), "stacksentry-storage-"),
  );
  database = join(root, "data", "store.sqlite");
  source = join(root, "source");
  mkdirSync(source);
});

afterEach(() => {
  for (const store of opened.splice(0)) store.close();
  rmSync(root, { recursive: true, force: true });
});

test("registration rejects a linked parent even when its child is a regular directory", () => {
  const alias = join(root, "alias");
  mkdirSync(join(source, "nested"));
  symlinkSync(source, alias, process.platform === "win32" ? "junction" : "dir");
  const store = open();
  expect(() => store.registerRepository(join(alias, "nested"))).toThrow(
    "alias",
  );
  expect(store.registerRepository(join(source, "nested")).root).toBe(
    join(source, "nested"),
  );
});

test("initializes and reopens a migrated database with an atomic versioned snapshot", () => {
  const store = open();
  const repo = store.registerRepository(source);
  expect(store.registerRepository(source)).toEqual(repo);
  expect(store.listRepositories()).toEqual([repo]);
  const job = store.createScan(repo.id, { maxDepth: 3 });
  expect(store.claimNextScan()).toMatchObject({
    id: job.id,
    status: "RUNNING",
  });
  store.finishScan(job.id, "COMPLETED", snapshot);
  store.close();
  expect(() => store.getScan(job.id)).toThrow("closed");
  const reopened = open();
  expect(reopened.getSnapshot(job.id)).toEqual(snapshot);
  expect(reopened.getGraph(job.id)).toEqual(snapshot.graph);
  expect(reopened.getEvidence(job.id)).toEqual(snapshot.evidence);
  expect(reopened.getFindings(job.id)).toEqual(snapshot.findings);
  expect(reopened.listScans({ repositoryId: repo.id })).toMatchObject([
    { id: job.id, status: "COMPLETED", configuration: { maxDepth: 3 } },
  ]);
  expect(reopened.getAttempts(job.id)).toMatchObject([
    { number: 1, status: "COMPLETED" },
  ]);
  expect(() => reopened.finishScan(job.id, "CANCELLED")).toThrow(
    "does not allow",
  );
  const raw = new DatabaseSync(database);
  try {
    expect(raw.prepare("SELECT version FROM schema_migrations").all()).toEqual([
      { version: 1 },
      { version: 2 },
      { version: 3 },
      { version: 4 },
    ]);
  } finally {
    raw.close();
  }
});

test("rolls back the snapshot if the job transition fails inside the transaction", () => {
  const store = open();
  const job = store.createScan(store.registerRepository(source).id);
  store.claimNextScan();
  const raw = new DatabaseSync(database);
  try {
    raw.exec(
      "CREATE TRIGGER deny_finish BEFORE UPDATE OF status ON scans BEGIN SELECT RAISE(ABORT,'test'); END",
    );
    expect(() => store.finishScan(job.id, "COMPLETED", snapshot)).toThrow(
      "operation failed",
    );
    expect(store.getSnapshot(job.id)).toBeNull();
    expect(store.getScan(job.id)?.status).toBe("RUNNING");
    expect(store.getAttempts(job.id)[0]?.status).toBe("RUNNING");
  } finally {
    raw.close();
  }
});

test("failed migrations are atomic and unsupported versions are rejected", () => {
  const raw = new DatabaseSync(":memory:");
  try {
    expect(() =>
      applyMigrations(raw, [
        ...migrations,
        { version: 5, sql: "CREATE TABLE extra(id INTEGER); INVALID" },
      ]),
    ).toThrow();
    expect(
      raw.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all(),
    ).toEqual([]);
    applyMigrations(raw);
    applyMigrations(raw);
    raw.exec("INSERT INTO schema_migrations VALUES (5,0)");
    expect(() => applyMigrations(raw)).toThrow("Unsupported");
  } finally {
    raw.close();
  }
});

test("cascades deletes and preserves source files and active jobs", () => {
  writeFileSync(join(source, "keep.ts"), "");
  const store = open();
  const repo = store.registerRepository(source);
  const first = store.createScan(repo.id);
  const second = store.createScan(repo.id);
  expect(store.deleteRepository(repo.id)).toBe(false);
  expect(store.claimNextScan()?.id).toBe(first.id);
  store.finishScan(first.id, "COMPLETED", snapshot);
  expect(store.deleteScan(first.id)).toBe(true);
  expect(store.getSnapshot(first.id)).toBeNull();
  expect(store.getAttempts(first.id)).toEqual([]);
  expect(store.claimNextScan()?.id).toBe(second.id);
  store.finishScan(second.id, "COMPLETED", snapshot);
  expect(store.deleteRepository(repo.id)).toBe(true);
  expect(store.getScan(second.id)).toBeNull();
  expect(store.getSnapshot(second.id)).toBeNull();
  expect(() => realpathSync(join(source, "keep.ts"))).not.toThrow();
});

test("rejects invalid records, dangling references, and exhausted capacities", () => {
  const store = open({ maxJobs: 2, maxSnapshotBytes: 1_024 });
  const repo = store.registerRepository(source);
  expect(() => store.registerRepository(root)).toThrow("outside");
  expect(() => store.createScan("missing")).toThrow("not found");
  expect(() => store.createScan(repo.id, { maxFiles: -1 })).toThrow(
    "configuration",
  );
  const job = store.createScan(repo.id);
  store.createScan(repo.id);
  expect(() => store.createScan(repo.id)).toThrow("capacity");
  store.claimNextScan();
  expect(() =>
    store.finishScan(job.id, "COMPLETED", {
      ...snapshot,
      evidence: [],
    }),
  ).toThrow("Invalid scan snapshot");
  expect(() =>
    store.finishScan(job.id, "COMPLETED", {
      ...snapshot,
      report: { status: "completed", padding: "é".repeat(600) },
    }),
  ).toThrow("byte limit");
  expect(store.getScan(job.id)?.status).toBe("RUNNING");
  const raw = new DatabaseSync(database);
  try {
    expect(() =>
      raw.exec(
        "INSERT INTO scan_attempts VALUES ('missing',1,0,NULL,'RUNNING')",
      ),
    ).toThrow("FOREIGN KEY");
  } finally {
    raw.close();
  }
});

test("recovers only running jobs and prunes terminal results only with explicit retention", () => {
  const store = open({ retainTerminalPerRepository: 1 });
  const repo = store.registerRepository(source);
  const first = store.createScan(repo.id);
  store.claimNextScan();
  const second = store.createScan(repo.id);
  const third = store.createScan(repo.id);
  expect(store.recoverInterrupted()).toBe(1);
  expect(store.getScan(first.id)?.status).toBe("INTERRUPTED");
  expect(store.getAttempts(first.id)[0]?.status).toBe("INTERRUPTED");
  expect(store.getScan(second.id)?.status).toBe("QUEUED");
  store.finishScan(third.id, "CANCELLED");
  expect(store.getScan(first.id)).toBeNull();
  expect(store.getScan(second.id)?.status).toBe("QUEUED");
  expect(
    store.listScans({ before: third.sequence, limit: 1 }).map(({ id }) => id),
  ).toEqual([second.id]);
});

test("runtime persistence survives restart, enforces revision and cascades with its scan", () => {
  const store = open();
  const repo = store.registerRepository(source);
  const scan = store.createScan(repo.id);
  store.claimNextScan();
  store.finishScan(scan.id, "COMPLETED", snapshot);
  const entry = {
    id: "test",
    scanId: scan.id,
    revision: 0,
    expiresAt: Date.now() + 60000,
  };
  store.saveRuntime(entry);
  store.close();
  const again = open();
  expect(again.readRuntime(scan.id, "test")).toBe(JSON.stringify(entry));
  expect(again.readRuntime("other", "test")).toBeUndefined();
  again.saveRuntime({ ...entry, revision: 1 });
  expect(() => again.saveRuntime({ ...entry, revision: 1 })).toThrow("changed");
  expect(again.getSnapshot(scan.id)).toEqual(snapshot);
  again.deleteScan(scan.id);
  expect(again.readRuntime(scan.id, "test")).toBeUndefined();
});

test("migration from v2 preserves existing scan history and expiry purge removes only due sessions", () => {
  mkdirSync(join(root, "data"));
  const raw = new DatabaseSync(database);
  try {
    applyMigrations(raw, migrations.slice(0, 2));
    raw
      .prepare("INSERT INTO repositories VALUES(?,?,?,?)")
      .run("repo", source, source, 1);
    raw.exec(
      "INSERT INTO scans(id,repository_id,status,created_at) VALUES ('old','repo','COMPLETED',1)",
    );
    raw
      .prepare("INSERT INTO scan_snapshots VALUES ('old',1,?)")
      .run(JSON.stringify(snapshot));
  } finally {
    raw.close();
  }
  const store = open();
  expect(store.getSnapshot("old")).toEqual(snapshot);
  const now = Date.now();
  for (const [id, expiresAt] of [
    ["first", now + 10000],
    ["second", now + 20000],
  ] as const)
    store.saveRuntime({ scanId: "old", revision: 0, id, expiresAt });
  store.purgeRuntime(now + 10000);
  expect(store.runtimeIds("old")).toEqual(["second"]);
  expect(store.getSnapshot("old")).toEqual(snapshot);
});

test("concurrent runtime revisions cannot replay or resurrect revoked data", async () => {
  const store = open(),
    repository = store.registerRepository(source);
  const scan = store.createScan(repository.id);
  store.claimNextScan();
  store.finishScan(scan.id, "COMPLETED", snapshot);
  const original = {
    scanId: scan.id,
    id: "first",
    expiresAt: Date.now() + 60000,
    revision: 0,
  };
  store.saveRuntime(original);
  const updates = await Promise.allSettled(
    [1, 2].map((n) =>
      Promise.resolve().then(() =>
        store.saveRuntime({ ...original, revision: 1, n }),
      ),
    ),
  );
  expect(updates.map((u) => u.status)).toEqual(["fulfilled", "rejected"]);
  store.deleteRuntime(scan.id, "first");
  expect(() => store.saveRuntime({ ...original, revision: 2 })).toThrow();
  store.saveRuntime({ ...original, id: "other" });
  store.purgeRuntime(original.expiresAt);
  expect(() =>
    store.saveRuntime({ ...original, id: "other", revision: 1 }),
  ).toThrow();
  store.saveRuntime(original);
  expect(store.deleteRepository(repository.id)).toBe(true);
  expect(() => store.saveRuntime({ ...original, revision: 1 })).toThrow();
  expect(store.readRuntime(scan.id, "first")).toBeUndefined();
});
test("a failed runtime update rolls back its revision across a restart", () => {
  const store = open(),
    repo = store.registerRepository(source);
  const scan = store.createScan(repo.id);
  store.claimNextScan();
  store.finishScan(scan.id, "COMPLETED", snapshot);
  const v = {
    scanId: scan.id,
    id: "session",
    expiresAt: Date.now() + 60000,
    revision: 0,
  };
  store.saveRuntime(v);
  const raw = new DatabaseSync(database);
  try {
    raw.exec(
      "CREATE TRIGGER reject_update BEFORE UPDATE ON runtime_sessions BEGIN SELECT RAISE(ABORT,'stop'); END",
    );
    expect(() => store.saveRuntime({ ...v, revision: 1 })).toThrow();
  } finally {
    raw.close();
  }
  store.close();
  expect(open().readRuntime(scan.id, v.id)).toEqual(JSON.stringify(v));
});

test("interrupted remediation keeps the repository lease and scan across restart", () => {
  const store = open(),
    repo = store.registerRepository(source),
    scan = store.createScan(repo.id);
  store.claimNextScan();
  store.finishScan(scan.id, "COMPLETED", snapshot);
  const active = {
    id: "one",
    repositoryId: repo.id,
    scanId: scan.id,
    revision: 0,
    state: "VERIFYING",
  };
  store.recordRemediation(active, true);
  store.close();
  const resumed = open();
  expect(resumed.remediationHistory(scan.id)).toEqual([JSON.stringify(active)]);
  expect(resumed.deleteRepository(repo.id)).toBe(false);
  expect(resumed.getSnapshot(scan.id)).toEqual(snapshot);
  expect(() =>
    resumed.recordRemediation({ ...active, id: "two" }, true),
  ).toThrow();
  const released = { ...active, state: "ROLLED_BACK", revision: 1 };
  resumed.recordRemediation(released, false);
  expect(() =>
    resumed.recordRemediation({ ...active, revision: 1 }, true),
  ).toThrow();
  expect(resumed.deleteRepository(repo.id)).toBe(true);
});
