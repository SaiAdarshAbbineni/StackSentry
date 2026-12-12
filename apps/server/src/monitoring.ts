import { watch } from "node:fs";
import { join } from "node:path";
import {
  isIgnoredDirectory,
  isSensitiveName,
  watchableDirectories,
} from "@stacksentry/core";
import type { ScanScheduler } from "@stacksentry/jobs";
import { StorageError } from "@stacksentry/storage";
import type { RepositoryRecord, ScanStorage } from "@stacksentry/storage";
import type { FastifyInstance } from "fastify";
import { ApiError, localDirectory } from "./security.js";
import { idParams } from "./schemas.js";

type WatchHandle = {
  close(): void;
  on(event: "error", listener: () => void): void;
};
type WatchDirectory = (
  directory: string,
  listener: (event: "change" | "rename", name: string | null) => void,
) => WatchHandle;

interface Monitor {
  repository: RepositoryRecord;
  mode: "active" | "paused";
  health: "starting" | "healthy" | "degraded";
  watchers: WatchHandle[];
  watcherGeneration?: object;
  abort: AbortController;
  changes: Set<string>;
  overflow: boolean;
  reload: boolean;
  lastChange: number | null;
  stale: boolean;
  timer?: NodeJS.Timeout;
  interval?: NodeJS.Timeout;
  refreshing: boolean;
}

const intervalMs = 5 * 60_000;
const debounceMs = 300;

export class RepositoryMonitoring {
  readonly #items = new Map<string, Monitor>();

  constructor(
    readonly storage: ScanStorage,
    readonly jobs: ScanScheduler,
    readonly authorize: (id: string) => RepositoryRecord,
    readonly watchDirectory: WatchDirectory = (directory, listener) =>
      watch(directory, { persistent: false }, listener),
    readonly directoryInventory: typeof watchableDirectories = watchableDirectories,
  ) {}

  status(id: string) {
    this.authorize(id);
    const monitor = this.#items.get(id);
    const history = this.storage.listScans({ repositoryId: id, limit: 100 });
    const running = history.find(
      ({ status }) => status === "QUEUED" || status === "RUNNING",
    );
    const completed = history.find(({ status }) => status === "COMPLETED");
    return {
      mode: monitor?.mode ?? "stopped",
      health: monitor?.health ?? "inactive",
      pending: !!monitor && (monitor.overflow || monitor.changes.size > 0),
      reconciling: monitor?.overflow ?? false,
      running: running?.id ?? null,
      latestCompleted: completed?.id ?? null,
      stale:
        !monitor ||
        monitor.stale ||
        !!running ||
        monitor.health !== "healthy" ||
        history[0]?.status !== "COMPLETED",
      lastChange: monitor?.lastChange ?? null,
    };
  }

  start(id: string): void {
    const repository = this.authorize(id);
    if (this.#items.has(id)) return;
    if (this.#items.size >= 4)
      throw new ApiError(
        429,
        "MONITOR_CAPACITY",
        "Too many monitored repositories.",
      );
    const monitor: Monitor = {
      repository,
      mode: "active",
      health: "starting",
      watchers: [],
      abort: new AbortController(),
      changes: new Set(),
      overflow: true,
      reload: true,
      refreshing: false,
      lastChange: null,
      stale: true,
    };
    this.#items.set(id, monitor);
    this.#activate(monitor);
  }

  pause(id: string): void {
    this.authorize(id);
    const monitor = this.#items.get(id);
    if (!monitor || monitor.mode === "paused") return;
    monitor.mode = "paused";
    monitor.stale = true;
    this.#release(monitor);
  }

  resume(id: string): void {
    this.authorize(id);
    const monitor = this.#items.get(id);
    if (!monitor || monitor.mode !== "paused") return;
    monitor.abort = new AbortController();
    monitor.mode = "active";
    monitor.health = "starting";
    monitor.overflow = true;
    monitor.reload = true;
    this.#activate(monitor);
  }

  stop(id: string): void {
    const monitor = this.#items.get(id);
    if (!monitor) return;
    this.#items.delete(id);
    this.#release(monitor);
  }

  close(): void {
    for (const id of this.#items.keys()) this.stop(id);
  }

  #release(monitor: Monitor): void {
    monitor.abort.abort();
    clearTimeout(monitor.timer);
    clearInterval(monitor.interval);
    delete monitor.timer;
    delete monitor.watcherGeneration;
    for (const watcher of monitor.watchers) watcher.close();
    monitor.watchers = [];
  }

  #activate(monitor: Monitor): void {
    monitor.interval = setInterval(() => {
      monitor.overflow = true;
      monitor.reload = true;
      monitor.stale = true;
      this.#schedule(monitor);
    }, intervalMs);
    monitor.interval.unref();
    if (monitor.refreshing) this.#schedule(monitor);
    else void this.#reconcile(monitor);
  }

  #schedule(monitor: Monitor, delay = debounceMs): void {
    if (
      monitor.mode !== "active" ||
      monitor.abort.signal.aborted ||
      monitor.timer
    )
      return;
    monitor.timer = setTimeout(() => {
      delete monitor.timer;
      if (monitor.refreshing) {
        this.#schedule(monitor, 1000);
        return;
      }
      void this.#reconcile(monitor);
    }, delay);
    monitor.timer.unref();
  }

  #dirty(monitor: Monitor, path?: string, reload = false): void {
    if (monitor.abort.signal.aborted) return;
    monitor.lastChange = Date.now();
    monitor.stale = true;
    monitor.reload ||= reload;
    if (!path || monitor.changes.size >= 256) {
      monitor.overflow = true;
      monitor.reload = true;
      monitor.changes.clear();
    } else if (!monitor.overflow) monitor.changes.add(path);
    this.#schedule(monitor);
  }

  async #reconcile(monitor: Monitor): Promise<void> {
    const { id, root } = monitor.repository;
    const signal = monitor.abort.signal;
    monitor.refreshing = true;
    try {
      this.authorize(id);
      if (monitor.reload) {
        monitor.reload = false;
        const next: WatchHandle[] = [];
        const generation = {};
        const isCurrent = () =>
          !signal.aborted && monitor.watcherGeneration === generation;
        try {
          const { directories, complete } = await this.directoryInventory(
            root,
            signal,
          );
          if (signal.aborted) return;
          for (const [path, ignore] of directories) {
            const directory = localDirectory(join(root, path));
            const watcher = this.watchDirectory(directory, (event, name) => {
              if (!isCurrent()) return;
              if (
                !name ||
                name.length > 4096 ||
                name === "." ||
                name === ".." ||
                /[\\/:\p{Cc}]/u.test(name)
              ) {
                this.#dirty(monitor);
                return;
              }
              if (isIgnoredDirectory(name) || isSensitiveName(name)) return;
              const location = path ? path + "/" + name : name;
              if (
                name !== ".gitignore" &&
                ignore?.(location, false) &&
                ignore(location, true)
              )
                return;
              this.#dirty(
                monitor,
                location,
                event === "rename" || name === ".gitignore",
              );
            });
            next.push(watcher);
            watcher.on("error", () => {
              if (!isCurrent()) return;
              monitor.health = "degraded";
              this.#dirty(monitor);
            });
          }
          monitor.watcherGeneration = generation;
          for (const watcher of monitor.watchers) watcher.close();
          monitor.watchers = next;
          monitor.health = complete && next.length > 0 ? "healthy" : "degraded";
        } catch {
          for (const watcher of next) watcher.close();
          if (signal.aborted) return;
          monitor.health = "degraded";
          monitor.reload = true;
          monitor.overflow = true;
        }
      }
      if (!monitor.overflow && monitor.changes.size === 0) return;
      const mostRecent = this.storage.listScans({
        repositoryId: id,
        limit: 1,
      })[0];
      if (mostRecent?.status === "QUEUED" || mostRecent?.status === "RUNNING") {
        this.#schedule(monitor, 1000);
        return;
      }
      this.jobs.submit(id, { mode: "incremental" });
      monitor.overflow = false;
      monitor.changes.clear();
      monitor.stale = false;
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof StorageError && error.code === "CAPACITY") {
        this.#schedule(monitor, 5000);
        return;
      }
      monitor.health = "degraded";
      monitor.stale = true;
      monitor.reload = true;
      monitor.overflow = true;
    } finally {
      monitor.refreshing = false;
    }
  }
}

export function registerMonitoring(
  app: FastifyInstance,
  monitoring: RepositoryMonitoring,
): void {
  const prefix = "/api/v1/repositories/:id/monitoring";
  app.get<{ Params: { id: string } }>(
    prefix,
    { schema: { params: idParams } },
    ({ params }) => monitoring.status(params.id),
  );
  for (const action of ["start", "stop", "pause", "resume"] as const)
    app.post<{ Params: { id: string } }>(
      prefix + "/" + action,
      { schema: { params: idParams } },
      ({ params }) => {
        monitoring.authorize(params.id);
        monitoring[action](params.id);
        return monitoring.status(params.id);
      },
    );
}
