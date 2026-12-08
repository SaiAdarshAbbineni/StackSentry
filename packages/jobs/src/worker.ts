import { parentPort, workerData } from "node:worker_threads";
import { scanRepository } from "@stacksentry/core";
import { projectScan } from "./projection.js";
import { record } from "./protocol.js";
import type { WorkerEvent } from "./protocol.js";

const port = parentPort;
if (!port) throw new Error("Worker requires a parent port.");

const input = record(workerData);
const configuration = record(input?.configuration);
const root = input?.root;
const maxFiles = configuration?.maxFiles;
const maxDepth = configuration?.maxDepth;
const limit = (value: unknown, maximum: number) =>
  value === undefined ||
  (typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= maximum);
const controller = new AbortController();
port.on("message", (message: unknown) => {
  if (record(message)?.type === "cancel") controller.abort();
});
const send = (event: WorkerEvent) => port.postMessage(event);

try {
  if (
    typeof root !== "string" ||
    root.length > 4_096 ||
    !configuration ||
    !limit(maxFiles, 250_000) ||
    !limit(maxDepth, 256)
  ) {
    throw new Error("Invalid worker task.");
  }
  const report = await scanRepository(root, {
    ...(typeof maxFiles === "number" ? { maxFiles } : {}),
    ...(typeof maxDepth === "number" ? { maxDepth } : {}),
    signal: controller.signal,
    onProgress: (progress) => send({ type: "progress", progress }),
  });
  const snapshot = projectScan(report);
  if (Buffer.byteLength(JSON.stringify(snapshot)) > 32 * 1024 ** 2) {
    send({ type: "failure", code: "SNAPSHOT_LIMIT" });
  } else send({ type: "result", snapshot });
} catch {
  send({ type: "failure", code: "WORKER_FAILED" });
} finally {
  port.close();
}
