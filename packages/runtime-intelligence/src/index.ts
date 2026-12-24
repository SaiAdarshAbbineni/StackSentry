import { createHash, randomUUID } from "node:crypto";
export interface RuntimeService {
  id: string;
  target?: number;
}
export interface RuntimeProcessIdentity {
  id: string;
  service: string | null;
  started: number;
}
export interface RuntimeEndpoint {
  method: string;
  route: string;
  port: number;
}
export interface RuntimeEvidence {
  id: string;
  traceId: string;
  spanId: string;
  parentSpanId?: string;
}
export interface RuntimeObservation extends RuntimeEndpoint, RuntimeEvidence {
  from: string;
  to: string;
  start: number;
  end: number;
  status: number;
}
export interface RuntimeCoverage {
  sampling: number | null;
  dropped: number;
  gaps: [number, number][];
}
export type RuntimeCorrelation =
  "correlated" | "runtime-only" | "ambiguous" | "unobserved";
type Pair = [string, string];
export interface StaticScope {
  services: RuntimeService[];
  links: Pair[];
}
export interface RuntimeCommunication {
  from: string;
  to: string;
  state: RuntimeCorrelation;
  confidence: "explicit" | "unknown";
  requests: number;
  errors: number;
  errorRate: number | null;
  medianMs: number | null;
  p95Ms: number | null;
  evidence: string | null;
}
export interface RuntimeAnalysisResult {
  schemaVersion: 1;
  graph: RuntimeCommunication[];
  findings: {
    rule:
      | "http-failure"
      | "communication-error"
      | "latency"
      | "unexpected"
      | "target-discrepancy";
    from: string;
    to: string;
    evidence: string;
    samples: number;
  }[];
}
export interface RuntimeObservationSession {
  schemaVersion: 1;
  id: string;
  repositoryId: string;
  scanId: string;
  revision: number;
  synthetic: boolean;
  start: number;
  end: number;
  expiresAt: number;
  instances: RuntimeProcessIdentity[];
  thresholdMs: number | null;
  allowed: Pair[] | null;
  staticScope: StaticScope;
  batches: {
    id: string;
    digest: string;
    coverage: RuntimeCoverage;
    count: number;
  }[];
  events: RuntimeObservation[];
  analysis: RuntimeAnalysisResult;
}
export class RuntimeError extends Error {
  constructor(readonly status = 400) {
    super("Invalid runtime metadata or consent.");
  }
}
function check(ok: unknown, status = 400): asserts ok {
  if (!ok) throw new RuntimeError(status);
}
function fields(value: unknown, keys: string) {
  check(value && typeof value === "object" && !Array.isArray(value));
  const allowed = keys.split(" ");
  check(Object.keys(value).every((key) => allowed.includes(key)));
  return value as Record<string, unknown>;
}
function list(value: unknown, max: number) {
  check(Array.isArray(value));
  check(value.length <= max, 413);
  return value as unknown[];
}
function id(value: unknown) {
  check(typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/u.test(value));
  return value;
}
function integer(n: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) {
  check(
    typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max,
  );
  return n;
}
function pairs<T>(value: unknown, read: (a: unknown, b: unknown) => [T, T]) {
  return list(value, 128).map((entry) => {
    const pair = list(entry, 2);
    check(pair.length === 2);
    return read(pair[0], pair[1]);
  });
}
const day = 86400000;
export function createSession(
  input: unknown,
  scope: StaticScope,
  now = Date.now(),
): RuntimeObservationSession {
  const v = fields(
    input,
    "schemaVersion repositoryId scanId consent synthetic start end expiresAt instances thresholdMs allowed",
  );
  check(
    v.schemaVersion === 1 &&
      v.consent === true &&
      typeof v.synthetic === "boolean",
  );
  check(scope.services.length <= 256 && scope.links.length <= 2048, 413);
  const start = integer(v.start, 0, now),
    end = integer(v.end, start + 1, Math.min(now, start + day));
  const expiresAt = integer(v.expiresAt, now + 1, now + 7 * day);
  const instances = list(v.instances, 64).map((row) => {
    const item = fields(row, "id service started");
    const service = item.service;
    check(
      service === null ||
        (typeof service === "string" &&
          scope.services.some((s) => s.id === service)),
    );
    return { id: id(item.id), service, started: integer(item.started, 0, end) };
  });
  const ids = new Set(instances.map((i) => i.id));
  check(ids.size === instances.length && ids.size > 0);
  const allowed =
    v.allowed === null
      ? null
      : pairs<string>(v.allowed, (a, b) => {
          const from = id(a),
            to = id(b);
          check(ids.has(from) && ids.has(to));
          return [from, to];
        });
  const session: RuntimeObservationSession = {
    schemaVersion: 1,
    id: randomUUID(),
    scanId: id(v.scanId),
    repositoryId: id(v.repositoryId),
    synthetic: v.synthetic,
    start,
    end,
    expiresAt,
    revision: 0,
    instances,
    thresholdMs: v.thresholdMs === null ? null : integer(v.thresholdMs, 1, day),
    allowed,
    staticScope: scope,
    batches: [],
    events: [],
    analysis: { schemaVersion: 1, graph: [], findings: [] },
  };
  session.analysis = analyze(session);
  return session;
}

// Restricted OTLP JSON. Never infer a peer from an address or span name.
function attributes(raw: unknown, strings: string[], ints: string[] = []) {
  const values = new Map<string, string | number>();
  for (const entry of list(raw, strings.length + ints.length)) {
    const attr = fields(entry, "key value");
    const key = attr.key;
    check(typeof key === "string" && !values.has(key));
    if (strings.includes(key)) {
      const value = fields(attr.value, "stringValue").stringValue;
      check(typeof value === "string");
      values.set(key, value);
    } else {
      check(ints.includes(key));
      const value = fields(attr.value, "intValue").intValue;
      check(typeof value === "string" && /^\d{1,5}$/u.test(value));
      values.set(key, Number(value));
    }
  }
  check(values.size === strings.length + ints.length);
  return values;
}
function millis(value: unknown) {
  check(typeof value === "string" && /^\d{7,19}$/u.test(value));
  return Number(BigInt(value) / 1000000n);
}
function otlp(raw: unknown) {
  const events: unknown[] = [];
  for (const item of list(raw, 64)) {
    const r = fields(item, "resource scopeSpans");
    const from = attributes(fields(r.resource, "attributes").attributes, [
      "service.instance.id",
    ]).get("service.instance.id");
    for (const scope of list(r.scopeSpans, 64)) {
      for (const entry of list(fields(scope, "spans").spans, 5000)) {
        check(events.length < 5000, 413);
        const s = fields(
          entry,
          "kind traceId spanId parentSpanId startTimeUnixNano endTimeUnixNano attributes",
        );
        check(
          s.kind === 3 &&
            /^[a-f0-9]{32}$/u.test(id(s.traceId)) &&
            !/^0+$/u.test(id(s.traceId)),
        );
        for (const key of [
          s.spanId,
          ...(s.parentSpanId === undefined ? [] : [s.parentSpanId]),
        ])
          check(/^[a-f0-9]{16}$/u.test(id(key)) && !/^0+$/u.test(id(key)));
        const attr = attributes(
          s.attributes,
          ["peer.service.instance.id", "http.request.method", "http.route"],
          ["http.response.status_code", "server.port"],
        );
        const start = millis(s.startTimeUnixNano),
          end = millis(s.endTimeUnixNano);
        check(
          BigInt(String(s.endTimeUnixNano)) >=
            BigInt(String(s.startTimeUnixNano)),
        );
        events.push({
          id: id(s.traceId) + "_" + id(s.spanId),
          traceId: s.traceId,
          spanId: s.spanId,
          parentSpanId: s.parentSpanId,
          from,
          to: attr.get("peer.service.instance.id"),
          method: attr.get("http.request.method"),
          route: attr.get("http.route"),
          status: attr.get("http.response.status_code"),
          port: attr.get("server.port"),
          start,
          end,
        });
      }
    }
  }
  return events;
}

export interface RuntimeTiming {
  validation: number;
  correlation: number;
  graph: number;
  diagnostics: number;
}
export function importBatch(
  session: RuntimeObservationSession,
  input: unknown,
  now = Date.now(),
  timing?: RuntimeTiming,
): RuntimeObservationSession {
  const started = performance.now();
  check(session.expiresAt > now, 410);
  const v = fields(
    input,
    "schemaVersion batchId consent events coverage resourceSpans",
  );
  check(v.schemaVersion === 1 && v.consent === true);
  const batchId = id(v.batchId);
  check((v.events === undefined) !== (v.resourceSpans === undefined));
  const entries =
    v.events === undefined ? otlp(v.resourceSpans) : list(v.events, 5000);
  check(entries.length);
  const serialized = JSON.stringify(input);
  check(Buffer.byteLength(serialized) <= 1048576, 413);
  const digest = createHash("sha256").update(serialized).digest("hex");
  const prior = session.batches.find((b) => b.id === batchId);
  if (prior) {
    check(prior.digest === digest, 409);
    return session;
  }
  check(
    session.batches.length < 128 &&
      entries.length + session.events.length <= 50000,
    413,
  );
  const c = fields(v.coverage, "sampling dropped gaps");
  const sampling = c.sampling;
  check(
    sampling === null ||
      (typeof sampling === "number" && sampling > 0 && sampling <= 1),
  );
  const coverage: RuntimeCoverage = {
    sampling,
    dropped: integer(c.dropped),
    gaps: pairs<number>(c.gaps, (a, b) => {
      const first = integer(a, session.start, session.end);
      return [first, integer(b, first + 1, session.end)];
    }),
  };
  const ids = new Set(session.events.map((e) => e.id));
  const spans = new Set(session.events.map((e) => e.traceId + ":" + e.spanId));
  const instances = new Map(session.instances.map((i) => [i.id, i]));
  const events = entries.map((row) => {
    const e = fields(
      row,
      "id traceId spanId parentSpanId from to start end method route port status",
    );
    const key = id(e.id),
      traceId = id(e.traceId),
      spanId = id(e.spanId);
    check(!ids.has(key) && !spans.has(traceId + ":" + spanId), 409);
    ids.add(key);
    spans.add(traceId + ":" + spanId);
    const from = instances.get(id(e.from)),
      to = instances.get(id(e.to));
    check(from && to);
    const start = integer(
      e.start,
      Math.max(session.start, from.started, to.started),
      session.end,
    );
    const method = id(e.method);
    check(
      ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(
        method,
      ),
    );
    const route = e.route;
    check(
      typeof route === "string" &&
        route.length <= 128 &&
        /^\/(?:[a-z][a-z_-]{0,23}|\{id\})?(?:\/(?:[a-z][a-z_-]{0,23}|\{id\}))*$/u.test(
          route,
        ) &&
        !route.includes("//"),
    );
    check(e.parentSpanId !== spanId);
    return {
      id: key,
      traceId,
      spanId,
      ...(e.parentSpanId === undefined
        ? {}
        : { parentSpanId: id(e.parentSpanId) }),
      from: from.id,
      to: to.id,
      start,
      end: integer(e.end, start, session.end),
      status: integer(e.status, 100, 599),
      method,
      route,
      port: integer(e.port, 1, 65535),
    };
  });
  const next = {
    ...session,
    events: session.events.concat(events),
    revision: session.revision + 1,
    batches: [
      ...session.batches,
      { id: batchId, digest, coverage, count: events.length },
    ],
  };
  if (timing) timing.validation += performance.now() - started;
  next.analysis = analyze(next, timing);
  check(Buffer.byteLength(JSON.stringify(next)) <= 32 * 1024 * 1024, 413);
  return next;
}

function analyze(
  s: RuntimeObservationSession,
  timing?: RuntimeTiming,
): RuntimeAnalysisResult {
  let stage = performance.now();
  function mark(key: keyof RuntimeTiming) {
    if (timing) {
      const end = performance.now();
      timing[key] += end - stage;
      stage = end;
    }
  }
  const graph: RuntimeCommunication[] = [],
    findings: RuntimeAnalysisResult["findings"] = [];
  const bindings = new Map(s.instances.map((i) => [i.id, i.service]));
  const services = new Map(s.staticScope.services.map((i) => [i.id, i]));
  const groups = new Map<string, RuntimeObservation[]>();
  for (const event of s.events) {
    const key = event.from + ":" + event.to;
    const group = groups.get(key) ?? [];
    group.push(event);
    groups.set(key, group);
  }
  const declared = new Set(
    s.staticScope.links.map((pair) => JSON.stringify(pair)),
  );
  const seen = new Set<string>();
  mark("graph");
  for (const group of groups.values()) {
    const first = group[0];
    if (!first) continue;
    const { from, to } = first;
    const a = bindings.get(from),
      b = bindings.get(to);
    const pair = JSON.stringify([a, b]);
    const mapped = !!a && !!b;
    if (mapped) seen.add(pair);
    const target = b ? services.get(b)?.target : undefined;
    mark("correlation");
    const failures = group.filter((e) => e.status >= 400);
    const durations = group.map((e) => e.end - e.start).sort((x, y) => x - y);
    const n = group.length;
    const p95 = durations[Math.ceil(n * 0.95) - 1] ?? 0;
    graph.push({
      from,
      to,
      state: !mapped
        ? "ambiguous"
        : declared.has(pair)
          ? "correlated"
          : "runtime-only",
      confidence: mapped ? "explicit" : "unknown",
      requests: n,
      errors: failures.length,
      errorRate: failures.length / n,
      medianMs:
        ((durations[Math.floor((n - 1) / 2)] ?? 0) +
          (durations[Math.floor(n / 2)] ?? 0)) /
        2,
      p95Ms: p95,
      evidence: first.id,
    });
    mark("graph");
    function report(
      rule: RuntimeAnalysisResult["findings"][number]["rule"],
      event?: RuntimeObservation,
    ) {
      if (event)
        findings.push({ rule, from, to, evidence: event.id, samples: n });
    }
    report("http-failure", failures[0]);
    if (mapped)
      report(
        "communication-error",
        failures.find((e) => e.status >= 500),
      );
    if (target !== undefined)
      report(
        "target-discrepancy",
        group.find((e) => e.port !== target),
      );
    if (s.thresholdMs !== null && n >= 20 && p95 > s.thresholdMs)
      report(
        "latency",
        group.find((e) => e.end - e.start === p95),
      );
    if (s.allowed && !s.allowed.some(([x, y]) => x === from && y === to))
      report("unexpected", first);
    mark("diagnostics");
  }
  for (const [from, to] of s.staticScope.links)
    if (!seen.has(JSON.stringify([from, to])))
      graph.push({
        from,
        to,
        state: "unobserved",
        confidence: "unknown",
        requests: 0,
        errors: 0,
        errorRate: null,
        medianMs: null,
        p95Ms: null,
        evidence: null,
      });
  mark("graph");
  return { schemaVersion: 1, graph, findings };
}
