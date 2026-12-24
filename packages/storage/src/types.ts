export type ScanState =
  | "QUEUED"
  | "RUNNING"
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED"
  | "CANCELLED"
  | "INTERRUPTED";
export type TerminalState = Exclude<ScanState, "QUEUED" | "RUNNING">;

export interface RepositoryRecord {
  id: string;
  root: string;
  createdAt: number;
}

export interface ScanConfiguration {
  mode?: "full" | "incremental";
  maxFiles?: number;
  maxDepth?: number;
}

export interface ScanRecord {
  id: string;
  sequence: number;
  repositoryId: string;
  status: ScanState;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  failureCode: string | null;
  configuration: ScanConfiguration;
}

export interface ScanAttempt {
  number: number;
  status: Exclude<ScanState, "QUEUED">;
  startedAt: number;
  finishedAt: number | null;
}

type SnapshotItem = Record<string, unknown> & { id: string };

export interface ScanSnapshot {
  schemaVersion: 1;
  system?: unknown;
  fingerprints?: unknown;
  report: Record<string, unknown> & {
    status: "completed" | "partial" | "failed" | "cancelled";
  };
  graph:
    | (Record<string, unknown> & {
        nodes: SnapshotItem[];
        edges: (SnapshotItem & {
          from: string;
          to: string;
          evidence: string[];
        })[];
      })
    | null;
  findings: (SnapshotItem & { entities: string[]; evidence: string[] })[];
  evidence: SnapshotItem[];
}

export class StorageError extends Error {
  constructor(
    readonly code:
      "INVALID" | "NOT_FOUND" | "CONFLICT" | "CAPACITY" | "CLOSED" | "DATABASE",
    message: string,
  ) {
    super(message);
    this.name = "StorageError";
  }
}
