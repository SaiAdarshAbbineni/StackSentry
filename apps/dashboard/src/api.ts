type RecordValue = Record<string, unknown>;
export function object(value: unknown): RecordValue {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Unexpected API response.");
  return value as RecordValue;
}
export function string(value: unknown): string {
  if (typeof value !== "string") throw new Error("Unexpected API response.");
  return value;
}
export function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Error("Unexpected API response.");
  return value;
}
export function list<T>(value: unknown, read: (entry: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new Error("Unexpected API response.");
  return (value as unknown[]).map(read);
}
export function boolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new Error("Unexpected API response.");
  return value;
}

const statuses = [
  "QUEUED",
  "RUNNING",
  "COMPLETED",
  "PARTIAL",
  "FAILED",
  "CANCELLED",
  "INTERRUPTED",
] as const;
export function state(value: unknown) {
  const found = statuses.find((item) => item === value);
  if (!found) throw new Error("Unexpected scan state.");
  return found;
}
export const active = (status: string) =>
  status === "QUEUED" || status === "RUNNING";
export function repository(value: unknown) {
  const item = object(value);
  return {
    id: string(item.id),
    root: string(item.root),
    createdAt: number(item.createdAt),
  };
}
export function scan(value: unknown) {
  const item = object(value);
  return {
    id: string(item.id),
    repositoryId: string(item.repositoryId),
    status: state(item.status),
    createdAt: number(item.createdAt),
    failureCode: item.failureCode === null ? null : string(item.failureCode),
  };
}
export function node(value: unknown) {
  const item = object(value);
  const properties = object(item.properties);
  return {
    id: string(item.id),
    kind: string(item.kind),
    label: string(properties.label),
    path: typeof properties.path === "string" ? properties.path : undefined,
    scope: typeof properties.scope === "string" ? properties.scope : undefined,
  };
}
export function edge(value: unknown) {
  const item = object(value);
  return {
    id: string(item.id),
    kind: string(item.kind),
    from: string(item.from),
    to: string(item.to),
    typeOnly: boolean(item.typeOnly),
    evidence: list(item.evidence, string),
  };
}
export function graph(value: unknown) {
  const item = object(value);
  const totals = object(item.totals);
  return {
    nodes: list(item.nodes, node),
    edges: list(item.edges, edge),
    truncated: boolean(item.truncated),
    totalNodes: number(totals.nodes),
    totalEdges: number(totals.edges),
    evidence: list(item.evidence, evidence),
    evidenceTruncated: boolean(item.evidenceTruncated),
  };
}
export function finding(value: unknown) {
  const item = object(value);
  return {
    id: string(item.id),
    title: string(item.title),
    description: string(item.description),
    severity: string(item.severity),
    certainty: string(item.certainty),
    ruleId: string(item.ruleId),
    recommendation: string(item.recommendation),
    limitations: list(item.limitations, string),
    entities: list(item.entities, string),
    evidence: list(item.evidence, string),
  };
}
export function evidence(value: unknown) {
  const item = object(value);
  if (item.kind === "source") {
    const source = object(item.source);
    const start = object(source.start);
    return {
      id: string(item.id),
      location: `${string(source.file)}:${number(start.line)}:${number(start.column)}`,
    };
  }
  return {
    id: string(item.id),
    location: `${string(item.manifest)} · ${string(item.dependency)}`,
  };
}

export function makeApi(token: string) {
  return async <T>(
    path: string,
    decode: (value: unknown) => T,
    init?: RequestInit,
  ): Promise<T> => {
    const response = await fetch("/api/v1" + path, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(15_000),
      headers: {
        Authorization: "Bearer " + token,
        ...(typeof init?.body === "string"
          ? { "Content-Type": "application/json" }
          : {}),
      },
    });
    if (!response.ok) {
      const text = new Map([
        [401, "The local token was rejected."],
        [
          403,
          "This path or browser context is outside the allowed local roots.",
        ],
        [409, "This operation conflicts with an active scan."],
        [429, "Local capacity is exhausted."],
      ]);
      throw new Error(
        text.get(response.status) ??
          `Local API request failed (HTTP ${response.status}).`,
      );
    }
    const data: unknown =
      response.status === 204 ? null : await response.json();
    return decode(data);
  };
}
export type Api = ReturnType<typeof makeApi>;
export type Repo = ReturnType<typeof repository>;
export type Scan = ReturnType<typeof scan>;
export type GraphNode = ReturnType<typeof node>;
export type GraphEdge = ReturnType<typeof edge>;

export function readStage(event: unknown): string | undefined {
  const item = object(event);
  if (!item.progress) return undefined;
  const progress = object(item.progress);
  if (typeof progress.stage === "string") return progress.stage;
  if (!progress.result) return undefined;
  return string(object(progress.result).stage);
}

export async function streamScan(
  token: string,
  id: string,
  signal: AbortSignal,
  onEvent: (event: unknown) => void,
): Promise<void> {
  const response = await fetch(`/api/v1/scans/${id}/events`, {
    headers: { Authorization: "Bearer " + token },
    signal,
  });
  if (!response.ok || !response.body)
    throw new Error("Live event stream unavailable.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (!signal.aborted) {
      const item = await reader.read();
      if (item.done) return;
      buffer += item.value;
      if (buffer.length > 65_536)
        throw new Error("Live event exceeded the buffer limit.");
      let index = buffer.indexOf("\n\n");
      while (index >= 0) {
        const frame = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const data = frame
          .split("\n")
          .find((line) => line.startsWith("data: "));
        if (data) onEvent(JSON.parse(data.slice(6)));
        index = buffer.indexOf("\n\n");
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
