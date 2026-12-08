import { Worker } from "node:worker_threads";
import { isSnapshot, StorageError } from "@stacksentry/storage";
import type {
  ScanConfiguration,
  ScanRecord,
  ScanSnapshot,
  ScanStorage,
  TerminalState,
} from "@stacksentry/storage";
import { readProgress, record } from "./protocol.js";
import type { JobEvent, WorkerTask, WorkerTransport } from "./protocol.js";
export type { JobEvent, WorkerTask, WorkerTransport } from "./protocol.js";

export interface SchedulerOptions {
  concurrency?: number;
  maxQueued?: number;
  timeoutMs?: number;
  cancellationGraceMs?: number;
  spawn?: (task: WorkerTask) => WorkerTransport;
  authorizeRoot?: (root: string) => boolean;
}

interface Active {
  worker: WorkerTransport;
  timeout?: NodeJS.Timeout;
  grace?: NodeJS.Timeout;
  snapshot?: ScanSnapshot;
  failure?: string;
  request?: "cancel" | "timeout";
}

const outcomes: Record<ScanSnapshot["report"]["status"], TerminalState> = {
  completed: "COMPLETED",
  partial: "PARTIAL",
  failed: "FAILED",
  cancelled: "CANCELLED",
};

function bounded(value: number, min: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new StorageError("INVALID", "Invalid scheduler configuration.");
  }
  return value;
}

export class ScanScheduler {
  readonly #active = new Map<string, Active>();
  readonly #listeners = new Set<(event: JobEvent) => void>();
  readonly #idleListeners = new Set<() => void>();
  readonly #concurrency: number;
  readonly #maxQueued: number;
  readonly #timeoutMs: number;
  readonly #graceMs: number;
  readonly #spawn: (task: WorkerTask) => WorkerTransport;
  readonly #release: () => void;
  readonly #authorize: ((root: string) => boolean) | undefined;
  #stopped = false;
  #failed = false;

  constructor(
    readonly storage: ScanStorage,
    options: SchedulerOptions = {},
  ) {
    this.#concurrency = bounded(options.concurrency ?? 1, 1, 4);
    this.#maxQueued = bounded(options.maxQueued ?? 32, 1, 256);
    this.#timeoutMs = bounded(options.timeoutMs ?? 120_000, 1, 3_600_000);
    this.#graceMs = bounded(options.cancellationGraceMs ?? 2_000, 1, 30_000);
    this.#authorize = options.authorizeRoot;
    this.#spawn =
      options.spawn ??
      ((workerData) =>
        new Worker(new URL("./worker.js", import.meta.url), {
          workerData,
          execArgv: [],
          resourceLimits: { maxOldGenerationSizeMb: 384 },
        }));
    this.#release = storage.acquireCoordinator();
    try {
      storage.recoverInterrupted();
      this.#pump();
    } catch (error) {
      this.#release();
      throw error;
    }
  }

  get failed(): boolean {
    return this.#failed;
  }

  subscribe(listener: (event: JobEvent) => void): () => void {
    if (this.#listeners.size >= 64)
      throw new StorageError("CAPACITY", "Too many scheduler listeners.");
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #event(
    id: string,
    status: JobEvent["status"],
    progress?: JobEvent["progress"],
  ): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener({
          version: 1,
          scanId: id,
          status,
          timestamp: Date.now(),
          ...(progress ? { progress } : {}),
        });
      } catch {
        this.#listeners.delete(listener);
      }
    }
  }

  submit(
    repositoryId: string,
    configuration: ScanConfiguration = {},
  ): ScanRecord {
    if (this.#stopped || this.#failed)
      throw new StorageError("CONFLICT", "The scheduler is unavailable.");
    const queued = this.storage.createScan(repositoryId, configuration, {
      maxQueued: this.#maxQueued,
      rejectDuplicate: true,
    });
    this.#event(queued.id, "QUEUED");
    this.#pump();
    return queued;
  }

  cancel(id: string): boolean {
    const active = this.#active.get(id);
    if (active) {
      if (active.request) return false;
      this.#request(active, "cancel");
      return true;
    }
    if (this.storage.getScan(id)?.status !== "QUEUED") return false;
    this.storage.finishScan(id, "CANCELLED");
    this.#event(id, "CANCELLED");
    return true;
  }

  stop(): Promise<void> {
    this.#stopped = true;
    for (const active of this.#active.values()) this.#request(active, "cancel");
    if (this.#active.size === 0) {
      this.#release();
      return Promise.resolve();
    }
    return new Promise((resolve) => this.#idleListeners.add(resolve));
  }

  #request(active: Active, reason: "cancel" | "timeout"): void {
    if (active.request) return;
    active.request = reason;
    clearTimeout(active.timeout);
    try {
      active.worker.postMessage({ type: "cancel" });
    } catch {
      active.failure ??= "WORKER_FAILED";
    }
    active.grace = setTimeout(() => {
      void active.worker.terminate().catch(() => {
        this.#failed = true;
      });
    }, this.#graceMs);
    active.grace.unref();
  }

  #pump(): void {
    while (
      !this.#stopped &&
      !this.#failed &&
      this.#active.size < this.#concurrency
    ) {
      let job: ScanRecord | null = null;
      try {
        job = this.storage.claimNextScan();
        if (!job) break;
        const repository = this.storage.getRepository(job.repositoryId);
        if (!repository)
          throw new StorageError(
            "NOT_FOUND",
            "Repository registration unavailable.",
          );
        if (this.#authorize && !this.#authorize(repository.root)) {
          this.#settle(job.id, "FAILED", undefined, "PATH_DENIED");
          continue;
        }
        const worker = this.#spawn({
          root: repository.root,
          configuration: job.configuration,
        });
        this.#start(job.id, worker);
      } catch {
        if (!job) {
          this.#failed = true;
          break;
        }
        this.#settle(job.id, "FAILED", undefined, "WORKER_START_FAILED");
      }
    }
  }

  #start(id: string, worker: WorkerTransport): void {
    const active: Active = { worker };
    this.#active.set(id, active);
    worker.on("message", (value) => {
      if (!this.#active.has(id) || active.request || active.failure) return;
      const message = record(value);
      if (message?.type === "progress") {
        const progress = readProgress(message.progress);
        if (progress) {
          this.#event(id, "RUNNING", progress);
          return;
        }
      } else if (
        message?.type === "result" &&
        !active.snapshot &&
        isSnapshot(message.snapshot)
      ) {
        active.snapshot = message.snapshot;
        return;
      } else if (
        message?.type === "failure" &&
        (message.code === "SNAPSHOT_LIMIT" || message.code === "WORKER_FAILED")
      ) {
        active.failure = message.code;
        return;
      }
      active.failure = "WORKER_PROTOCOL";
      void worker.terminate().catch(() => {
        this.#failed = true;
      });
    });
    worker.on("error", () => {
      active.failure ??= "WORKER_FAILED";
    });
    worker.on("exit", (code) => {
      if (!this.#active.delete(id)) return;
      clearTimeout(active.timeout);
      clearTimeout(active.grace);
      if (active.request === "cancel") this.#settle(id, "CANCELLED");
      else if (active.request === "timeout")
        this.#settle(id, "FAILED", undefined, "TIMEOUT");
      else if (active.failure || code !== 0 || !active.snapshot) {
        this.#settle(id, "FAILED", undefined, active.failure ?? "WORKER_EXIT");
      } else
        this.#settle(
          id,
          outcomes[active.snapshot.report.status],
          active.snapshot,
        );
      this.#pump();
      if (this.#active.size === 0) {
        if (this.#stopped) this.#release();
        for (const resolve of this.#idleListeners) resolve();
        this.#idleListeners.clear();
      }
    });
    active.timeout = setTimeout(
      () => this.#request(active, "timeout"),
      this.#timeoutMs,
    );
    active.timeout.unref();
    this.#event(id, "RUNNING");
  }

  #settle(
    id: string,
    status: TerminalState,
    snapshot?: ScanSnapshot,
    failure?: string,
  ): void {
    try {
      this.storage.finishScan(id, status, snapshot, failure);
      this.#event(id, status);
    } catch {
      try {
        this.storage.finishScan(
          id,
          "FAILED",
          undefined,
          "RESULT_PERSISTENCE_FAILED",
        );
        this.#event(id, "FAILED");
      } catch {
        this.#failed = true;
      }
    }
  }
}
