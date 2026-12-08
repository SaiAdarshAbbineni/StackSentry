import type { ScanProgress } from "@stacksentry/core";
import type {
  ScanConfiguration,
  ScanSnapshot,
  ScanState,
} from "@stacksentry/storage";

export interface WorkerTask {
  repositoryId?: string;
  root: string;
  configuration: ScanConfiguration;
}
export interface WorkerTransport {
  on(event: "message", callback: (value: unknown) => void): void;
  on(event: "error", callback: () => void): void;
  on(event: "exit", callback: (code: number) => void): void;
  postMessage(value: { type: "cancel" }): void;
  terminate(): Promise<number>;
}
export type WorkerEvent =
  | { type: "progress"; progress: ScanProgress }
  | { type: "result"; snapshot: ScanSnapshot }
  | { type: "failure"; code: "SNAPSHOT_LIMIT" | "WORKER_FAILED" };
export interface JobEvent {
  version: 1;
  scanId: string;
  status: ScanState;
  timestamp: number;
  progress?: ScanProgress;
}

export function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

const stages = [
  "discovery",
  "profiling",
  "static-analysis",
  "graph",
  "diagnostics",
] as const;
const statuses = [
  "completed",
  "partial",
  "cancelled",
  "failed",
  "skipped",
] as const;

export function readProgress(value: unknown): ScanProgress | null {
  const item = record(value);
  if (item?.type === "SCAN_CANCELLED") return { type: "SCAN_CANCELLED" };
  if (item?.type === "STAGE_STARTED") {
    const stage = stages.find((name) => name === item.stage);
    return stage ? { type: item.type, stage } : null;
  }
  if (item?.type === "STAGE_COMPLETED" || item?.type === "STAGE_FAILED") {
    const result = record(item.result);
    const stage = stages.find((name) => name === result?.stage);
    const status = statuses.find((name) => name === result?.status);
    const elapsed = result?.durationMs;
    if (
      stage &&
      status &&
      typeof elapsed === "number" &&
      Number.isFinite(elapsed) &&
      elapsed >= 0
    ) {
      return {
        type: item.type,
        result: { stage, status, durationMs: elapsed },
      };
    }
  }
  return null;
}
