import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { SQLOutputValue } from "node:sqlite";
import {
  defaultDatabasePath,
  prepareLocation,
  repositoryRoot,
} from "./location.js";
import { applyMigrations, transaction } from "./migrations.js";
import { encodeSnapshot, isSnapshot } from "./snapshot.js";
import { StorageError } from "./types.js";
import type {
  RepositoryRecord,
  ScanAttempt,
  ScanConfiguration,
  ScanRecord,
  ScanSnapshot,
  ScanState,
  TerminalState,
} from "./types.js";

export { defaultDatabasePath, StorageError };
export { isSnapshot } from "./snapshot.js";
export type * from "./types.js";

export interface StorageOptions {
  filename?: string;
  maxJobs?: number;
  maxSnapshotBytes?: number;
  maxDatabaseBytes?: number;
  retainTerminalPerRepository?: number;
}

export interface ScanHistoryOptions {
  repositoryId?: string;
  before?: number;
  limit?: number;
}

type Row = Record<string, SQLOutputValue>;
function integer(value: number, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new StorageError(
      "INVALID",
      "Invalid storage limit or scan configuration.",
    );
  }
  return value;
}

function scan(row: Row): ScanRecord {
  return {
    id: String(row.id),
    sequence: Number(row.sequence),
    repositoryId: String(row.repository_id),
    status: row.status as ScanState,
    createdAt: Number(row.created_at),
    startedAt: row.started_at === null ? null : Number(row.started_at),
    finishedAt: row.finished_at === null ? null : Number(row.finished_at),
    failureCode: row.failure_code === null ? null : String(row.failure_code),
    configuration: {
      ...(row.mode === "incremental" ? { mode: "incremental" } : {}),
      ...(row.max_files === null ? {} : { maxFiles: Number(row.max_files) }),
      ...(row.max_depth === null ? {} : { maxDepth: Number(row.max_depth) }),
    },
  };
}

function repository(row: Row): RepositoryRecord {
  return {
    id: String(row.id),
    root: String(row.root),
    createdAt: Number(row.created_at),
  };
}

const terminalStates = new Set<string>([
  "COMPLETED",
  "PARTIAL",
  "FAILED",
  "CANCELLED",
  "INTERRUPTED",
]);
const snapshotStates = new Map<string, string>([
  ["completed", "COMPLETED"],
  ["partial", "PARTIAL"],
  ["failed", "FAILED"],
  ["cancelled", "CANCELLED"],
]);

export class ScanStorage {
  readonly #db: DatabaseSync;
  readonly #filename: string;
  readonly #maxJobs: number;
  readonly #maxSnapshotBytes: number;
  readonly #retention: number | undefined;
  #closed = false;
  #coordinator: DatabaseSync | undefined;

  constructor(options: StorageOptions = {}) {
    this.#maxJobs = integer(options.maxJobs ?? 500, 1, 100_000);
    this.#maxSnapshotBytes = integer(
      options.maxSnapshotBytes ?? 32 * 1024 ** 2,
      1,
      64 * 1024 ** 2,
    );
    const maxDatabaseBytes = integer(
      options.maxDatabaseBytes ?? 256 * 1024 ** 2,
      128 * 1024,
      2 * 1024 ** 3,
    );
    this.#retention =
      options.retainTerminalPerRepository === undefined
        ? undefined
        : integer(options.retainTerminalPerRepository, 1, this.#maxJobs);
    try {
      this.#filename = prepareLocation(
        options.filename ?? defaultDatabasePath(),
      );
      this.#db = new DatabaseSync(this.#filename);
      try {
        this.#db.exec(
          "PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2500; PRAGMA journal_mode=DELETE",
        );
        const pageSize = Number(
          this.#db.prepare("PRAGMA page_size").get()?.page_size,
        );
        const limit = Math.floor(maxDatabaseBytes / pageSize);
        const effective = Number(
          this.#db.prepare(`PRAGMA max_page_count=${limit}`).get()
            ?.max_page_count,
        );
        if (effective > limit)
          throw new StorageError(
            "CAPACITY",
            "Existing database exceeds the configured page limit.",
          );
        applyMigrations(this.#db);
      } catch (error) {
        this.#db.close();
        throw error;
      }
    } catch (error) {
      if (error instanceof StorageError) throw error;
      throw new StorageError("DATABASE", "Could not initialize scan storage.");
    }
  }

  #use<T>(operation: () => T): T {
    if (this.#closed)
      throw new StorageError("CLOSED", "Scan storage is closed.");
    try {
      return operation();
    } catch (error) {
      if (error instanceof StorageError) throw error;
      if (
        error instanceof Error &&
        "errcode" in error &&
        error.errcode === 13
      ) {
        throw new StorageError("CAPACITY", "Scan storage is full.");
      }
      throw new StorageError("DATABASE", "Scan storage operation failed.");
    }
  }

  close(): void {
    if (this.#closed) return;
    if (this.#coordinator)
      throw new StorageError(
        "CONFLICT",
        "Stop the scan scheduler before closing storage.",
      );
    this.#use(() => this.#db.close());
    this.#closed = true;
  }

  acquireCoordinator(): () => void {
    return this.#use(() => {
      if (this.#coordinator)
        throw new StorageError(
          "CONFLICT",
          "A scan scheduler already owns this database.",
        );
      const filename =
        this.#filename === ":memory:"
          ? ":memory:"
          : prepareLocation(this.#filename + ".scheduler.sqlite");
      const lock = new DatabaseSync(filename);
      try {
        lock.exec("PRAGMA busy_timeout=0; BEGIN IMMEDIATE");
      } catch {
        lock.close();
        throw new StorageError(
          "CONFLICT",
          "A scan scheduler already owns this database.",
        );
      }
      this.#coordinator = lock;
      return () => {
        if (this.#coordinator !== lock) return;
        lock.close();
        this.#coordinator = undefined;
      };
    });
  }

  registerRepository(path: string): RepositoryRecord {
    return this.#use(() => {
      const { root, key } = repositoryRoot(path, this.#filename);
      const id = randomUUID();
      const createdAt = Date.now();
      this.#db
        .prepare(
          "INSERT INTO repositories (id,root,root_key,created_at) VALUES (?,?,?,?) ON CONFLICT(root_key) DO NOTHING",
        )
        .run(id, root, key, createdAt);
      const row = this.#db
        .prepare("SELECT * FROM repositories WHERE root_key = ?")
        .get(key);
      if (!row)
        throw new StorageError(
          "DATABASE",
          "Repository registration could not be retrieved.",
        );
      return repository(row);
    });
  }

  getRepository(id: string): RepositoryRecord | null {
    return this.#use(() => {
      const row = this.#db
        .prepare("SELECT * FROM repositories WHERE id=?")
        .get(id);
      return row ? repository(row) : null;
    });
  }

  listRepositories(limit = 100, offset = 0): RepositoryRecord[] {
    return this.#use(() =>
      this.#db
        .prepare(
          "SELECT * FROM repositories ORDER BY created_at DESC, id LIMIT ? OFFSET ?",
        )
        .all(integer(limit, 1, 100), integer(offset, 0, 100_000))
        .map(repository),
    );
  }

  deleteRepository(id: string): boolean {
    return this.#use(
      () =>
        Number(
          this.#db
            .prepare(
              "DELETE FROM repositories WHERE id=? AND NOT EXISTS (SELECT 1 FROM scans WHERE repository_id=? AND status IN ('QUEUED','RUNNING'))",
            )
            .run(id, id).changes,
        ) > 0,
    );
  }

  createScan(
    repositoryId: string,
    configuration: ScanConfiguration = {},
    queue: { maxQueued?: number; rejectDuplicate?: boolean } = {},
  ): ScanRecord {
    return this.#use(() =>
      transaction(this.#db, () => {
        if (!this.getRepository(repositoryId))
          throw new StorageError(
            "NOT_FOUND",
            "Repository registration was not found.",
          );
        if (
          queue.rejectDuplicate &&
          this.#db
            .prepare(
              "SELECT 1 FROM scans WHERE repository_id=? AND status IN ('QUEUED','RUNNING') LIMIT 1",
            )
            .get(repositoryId)
        ) {
          throw new StorageError(
            "CONFLICT",
            "Repository already has an active scan.",
          );
        }
        if (
          queue.maxQueued !== undefined &&
          Number(
            this.#db
              .prepare(
                "SELECT count(*) AS total FROM scans WHERE status='QUEUED'",
              )
              .get()?.total,
          ) >= integer(queue.maxQueued, 1, 256)
        ) {
          throw new StorageError("CAPACITY", "The scan queue is full.");
        }
        const count = Number(
          this.#db.prepare("SELECT count(*) AS total FROM scans").get()?.total,
        );
        if (count >= this.#maxJobs)
          throw new StorageError("CAPACITY", "Scan history is at capacity.");
        const maxFiles =
          configuration.maxFiles === undefined
            ? null
            : integer(configuration.maxFiles, 0, 250_000);
        const maxDepth =
          configuration.maxDepth === undefined
            ? null
            : integer(configuration.maxDepth, 0, 256);
        const mode = configuration.mode ?? "full";
        if (mode !== "full" && mode !== "incremental")
          throw new StorageError("INVALID", "Invalid scan mode.");
        const row = this.#db
          .prepare(
            "INSERT INTO scans(id,repository_id,status,max_files,max_depth,created_at,mode) VALUES (?,?,'QUEUED',?,?,?,?) RETURNING *",
          )
          .get(
            randomUUID(),
            repositoryId,
            maxFiles,
            maxDepth,
            Date.now(),
            mode,
          );
        if (!row)
          throw new StorageError(
            "DATABASE",
            "Queued scan could not be recorded.",
          );
        return scan(row);
      }),
    );
  }

  getScan(id: string): ScanRecord | null {
    return this.#use(() => {
      const row = this.#db.prepare("SELECT * FROM scans WHERE id=?").get(id);
      return row ? scan(row) : null;
    });
  }

  listScans({
    repositoryId,
    before = Number.MAX_SAFE_INTEGER,
    limit = 50,
  }: ScanHistoryOptions = {}): ScanRecord[] {
    return this.#use(() =>
      this.#db
        .prepare(
          repositoryId === undefined
            ? "SELECT * FROM scans WHERE sequence < ? ORDER BY sequence DESC LIMIT ?"
            : "SELECT * FROM scans WHERE sequence < ? AND repository_id = ? ORDER BY sequence DESC LIMIT ?",
        )
        .all(
          integer(before, 1, Number.MAX_SAFE_INTEGER),
          ...(repositoryId === undefined ? [] : [repositoryId]),
          integer(limit, 1, 100),
        )
        .map(scan),
    );
  }

  claimNextScan(): ScanRecord | null {
    return this.#use(() =>
      transaction(this.#db, () => {
        const now = Date.now();
        const row = this.#db
          .prepare(
            "UPDATE scans SET status='RUNNING',started_at=? WHERE sequence=(SELECT sequence FROM scans WHERE status='QUEUED' ORDER BY sequence LIMIT 1) RETURNING *",
          )
          .get(now);
        if (!row) return null;
        this.#db
          .prepare(
            "INSERT INTO scan_attempts(scan_id,number,started_at,status) VALUES (?,1,?,'RUNNING')",
          )
          .run(String(row.id), now);
        return scan(row);
      }),
    );
  }

  getAttempts(id: string): ScanAttempt[] {
    return this.#use(() =>
      this.#db
        .prepare("SELECT * FROM scan_attempts WHERE scan_id=? ORDER BY number")
        .all(id)
        .map((row) => ({
          number: Number(row.number),
          status: row.status as ScanAttempt["status"],
          startedAt: Number(row.started_at),
          finishedAt: row.finished_at === null ? null : Number(row.finished_at),
        })),
    );
  }

  #prune(repositoryId: string): void {
    if (this.#retention === undefined) return;
    this.#db
      .prepare(
        "DELETE FROM scans WHERE repository_id=? AND id IN (SELECT id FROM scans WHERE repository_id=? AND status NOT IN ('QUEUED','RUNNING') ORDER BY sequence DESC LIMIT -1 OFFSET ?)",
      )
      .run(repositoryId, repositoryId, this.#retention);
  }

  finishScan(
    id: string,
    status: TerminalState,
    snapshot?: ScanSnapshot,
    failureCode?: string,
  ): void {
    this.#use(() => {
      if (
        !terminalStates.has(status) ||
        ((status === "COMPLETED" || status === "PARTIAL") && !snapshot) ||
        (snapshot && snapshotStates.get(snapshot.report?.status) !== status) ||
        (failureCode !== undefined &&
          !/^[A-Z][A-Z0-9_]{0,63}$/u.test(failureCode))
      ) {
        throw new StorageError("INVALID", "Invalid scan outcome.");
      }
      const payload = snapshot
        ? encodeSnapshot(snapshot, this.#maxSnapshotBytes)
        : null;
      transaction(this.#db, () => {
        const row = this.#db.prepare("SELECT * FROM scans WHERE id=?").get(id);
        if (!row) throw new StorageError("NOT_FOUND", "Scan was not found.");
        if (
          row.status !== "RUNNING" &&
          !(row.status === "QUEUED" && status === "CANCELLED" && !snapshot)
        ) {
          throw new StorageError(
            "CONFLICT",
            "Scan state does not allow this transition.",
          );
        }
        if (payload !== null)
          this.#db
            .prepare(
              "INSERT INTO scan_snapshots(scan_id,schema_version,payload) VALUES (?,1,?)",
            )
            .run(id, payload);
        const now = Date.now();
        this.#db
          .prepare(
            "UPDATE scans SET status=?,finished_at=?,failure_code=? WHERE id=?",
          )
          .run(status, now, failureCode ?? null, id);
        this.#db
          .prepare(
            "UPDATE scan_attempts SET status=?,finished_at=? WHERE scan_id=? AND status='RUNNING'",
          )
          .run(status, now, id);
        this.#prune(String(row.repository_id));
      });
    });
  }

  recoverInterrupted(): number {
    return this.#use(() =>
      transaction(this.#db, () => {
        const now = Date.now();
        const affected = this.#db
          .prepare(
            "UPDATE scans SET status='INTERRUPTED',finished_at=?,failure_code='PROCESS_INTERRUPTED' WHERE status='RUNNING' RETURNING repository_id",
          )
          .all(now);
        this.#db
          .prepare(
            "UPDATE scan_attempts SET status='INTERRUPTED',finished_at=? WHERE status='RUNNING'",
          )
          .run(now);
        for (const id of new Set(
          affected.map((row) => String(row.repository_id)),
        ))
          this.#prune(id);
        return affected.length;
      }),
    );
  }

  getSnapshot(id: string): ScanSnapshot | null {
    return this.#use(() => {
      const row = this.#db
        .prepare("SELECT payload FROM scan_snapshots WHERE scan_id=?")
        .get(id);
      if (!row) return null;
      const parsed: unknown = JSON.parse(String(row.payload));
      if (!isSnapshot(parsed))
        throw new StorageError("DATABASE", "Stored scan snapshot is invalid.");
      return parsed;
    });
  }

  getGraph(id: string): ScanSnapshot["graph"] {
    return this.getSnapshot(id)?.graph ?? null;
  }

  getFindings(id: string): ScanSnapshot["findings"] | null {
    return this.getSnapshot(id)?.findings ?? null;
  }

  getEvidence(id: string): ScanSnapshot["evidence"] | null {
    return this.getSnapshot(id)?.evidence ?? null;
  }

  deleteScan(id: string): boolean {
    return this.#use(
      () =>
        Number(
          this.#db
            .prepare(
              "DELETE FROM scans WHERE id=? AND status NOT IN ('QUEUED','RUNNING')",
            )
            .run(id).changes,
        ) > 0,
    );
  }
}
