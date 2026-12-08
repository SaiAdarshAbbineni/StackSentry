import { parentPort } from "node:worker_threads";
import { ExtractionCache, scanRepository } from "@stacksentry/core";
import { projectScan } from "./projection.js";
import { record } from "./protocol.js";
import type { WorkerEvent } from "./protocol.js";

const port = parentPort;
if (!port) throw new Error("Worker requires a parent port.");

const cache = new ExtractionCache();
let owner = "";
let controller: AbortController | undefined;
const send = (event: WorkerEvent) => port.postMessage(event);
const limit = (value: unknown, maximum: number) =>
  value === undefined ||
  (typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= maximum);

async function scan(value: unknown, signal: AbortSignal): Promise<void> {
  const input = record(value);
  const config = record(input?.configuration);
  const root = input?.root;
  const maxFiles = config?.maxFiles;
  const maxDepth = config?.maxDepth;
  const mode = config?.mode ?? "full";
  if (
    typeof root !== "string" ||
    root.length > 4096 ||
    !config ||
    !limit(maxFiles, 250_000) ||
    !limit(maxDepth, 256) ||
    (mode !== "full" && mode !== "incremental")
  ) {
    send({ type: "failure", code: "WORKER_FAILED" });
    return;
  }
  const key = JSON.stringify([input?.repositoryId, root]);
  if (owner !== key) {
    cache.clear();
    owner = key;
  }
  const report = await scanRepository(root, {
    ...(typeof maxFiles === "number" ? { maxFiles } : {}),
    ...(typeof maxDepth === "number" ? { maxDepth } : {}),
    signal,
    extractionCache: cache,
    refreshExtractionCache: mode === "full",
    onProgress: (progress) => send({ type: "progress", progress }),
  });
  if (
    signal.aborted ||
    report.status === "failed" ||
    report.status === "cancelled"
  )
    cache.clear();
  const started = performance.now();
  const snapshot = projectScan(report, mode);
  const bytes = Buffer.byteLength(JSON.stringify(snapshot));
  snapshot.report.serializationMs = performance.now() - started;
  if (bytes + 128 > 32 * 1024 ** 2)
    send({ type: "failure", code: "SNAPSHOT_LIMIT" });
  else send({ type: "result", snapshot });
}

port.on("message", (value: unknown) => {
  const message = record(value);
  if (message?.type === "cancel") controller?.abort();
  else if (message?.type === "scan" && !controller) {
    controller = new AbortController();
    void scan(message.task, controller.signal)
      .catch(() => {
        cache.clear();
        send({ type: "failure", code: "WORKER_FAILED" });
      })
      .finally(() => {
        controller = undefined;
      });
  }
});
