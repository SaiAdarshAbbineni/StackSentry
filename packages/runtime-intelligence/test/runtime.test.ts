import { test, expect } from "vitest";
import { createSession, importBatch } from "../src/index.js";
const now = Date.parse("2026-12-20T12:00:00.000Z");
const config = {
  schemaVersion: 1,
  repositoryId: "repo",
  scanId: "scan",
  consent: true,
  synthetic: true,
  start: now - 10000,
  end: now,
  expiresAt: now + 60000,
  instances: [
    { id: "alpha", service: "front", started: now - 20000 },
    { id: "beta", service: "gateway", started: now - 20000 },
    { id: "other", service: null, started: now - 30000 },
  ],
  thresholdMs: 150,
  allowed: [["beta", "alpha"]],
};
const init = () =>
  createSession(
    config,
    {
      services: [{ id: "front" }, { id: "gateway", target: 7000 }],
      links: [
        ["front", "gateway"],
        ["gateway", "front"],
      ],
    },
    now,
  );
const event = {
  id: "sample",
  traceId: "aa",
  spanId: "bb",
  from: "alpha",
  to: "beta",
  method: "GET",
  route: "/health",
  status: 502,
  port: 7100,
  start: now - 500,
  end: now - 100,
};
const batch = {
  schemaVersion: 1,
  batchId: "first",
  consent: true,
  coverage: { sampling: null, dropped: 2, gaps: [] },
  events: [event],
};
test("independent failure, policy, discrepancy and latency signals have separate evidence", () => {
  const events = Array.from({ length: 20 }, (_, i) => ({
    ...event,
    id: "e" + i,
    spanId: "s" + i,
    status: i ? 200 : 502,
  }));
  const session = importBatch(init(), { ...batch, events }, now);
  expect(session.analysis.graph[0]).toMatchObject({
    requests: 20,
    errors: 1,
    errorRate: 0.05,
    medianMs: 400,
    p95Ms: 400,
    state: "correlated",
  });
  expect(session.analysis.findings.map((f) => f.rule).sort()).toEqual([
    "communication-error",
    "http-failure",
    "latency",
    "target-discrepancy",
    "unexpected",
  ]);
  expect(session.analysis.graph[1]?.state).toBe("unobserved");
  expect(session.analysis.findings.every((f) => f.evidence === "e0")).toBe(
    true,
  );
});
test("an unbound peer preserves uncertainty and small samples cannot support latency", () => {
  const out = importBatch(
    init(),
    { ...batch, events: [{ ...event, status: 200, to: "other" }] },
    now,
  );
  expect(out.analysis.graph[0]?.state).toBe("ambiguous");
  expect(out.analysis.findings.map((f) => f.rule)).toEqual(["unexpected"]);
  expect(
    importBatch(
      out,
      { ...batch, events: [{ ...event, status: 200, to: "other" }] },
      now,
    ),
  ).toBe(out);
  expect(() => importBatch(out, batch, now)).toThrow();
});
test.each([
  { route: "/health?key=CANARY" },
  { authorization: "CANARY" },
  { from: "unknown" },
  { end: now + 1 },
  { status: 900 },
  { start: now - 30000 },
  { duration: -1 },
])("invalid event fails atomically", (bad) => {
  const old = init();
  expect(() =>
    importBatch(old, { ...batch, events: [{ ...event, ...bad }] }, now),
  ).toThrow();
  expect(old.events).toHaveLength(0);
});
test("reject oversized batches and expired or unapproved access", () => {
  expect(() =>
    importBatch(init(), { ...batch, events: Array(5001).fill(event) }, now),
  ).toThrow();
  expect(() => importBatch(init(), batch, now + 60000)).toThrow();
  expect(() =>
    importBatch(init(), { ...batch, consent: false }, now),
  ).toThrow();
});

test("restricted OTLP client span pairs only explicit process identities and rejects extra attributes", () => {
  const span = {
    kind: 3,
    traceId: "1".repeat(32),
    spanId: "2".repeat(16),
    startTimeUnixNano: String(now - 500) + "000000",
    endTimeUnixNano: String(now - 100) + "000000",
    attributes: [
      { key: "peer.service.instance.id", value: { stringValue: "beta" } },
      { key: "http.request.method", value: { stringValue: "GET" } },
      { key: "http.route", value: { stringValue: "/health" } },
      { key: "http.response.status_code", value: { intValue: "200" } },
      { key: "server.port", value: { intValue: "7000" } },
    ],
  };
  const input = {
    ...batch,
    events: undefined,
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: "service.instance.id", value: { stringValue: "alpha" } },
          ],
        },
        scopeSpans: [{ spans: [span] }],
      },
    ],
  };
  expect(importBatch(init(), input, now).events[0]).toMatchObject({
    from: "alpha",
    to: "beta",
    status: 200,
    start: now - 500,
    end: now - 100,
  });
  span.attributes.push({
    key: "authorization",
    value: { stringValue: "CANARY" },
  });
  expect(() => importBatch(init(), input, now)).toThrow();
});

test("a reverse call remains runtime-only while a declared direction stays unobserved", () => {
  const session = createSession(
    { ...config, allowed: null },
    {
      services: [{ id: "front" }, { id: "gateway" }],
      links: [["front", "gateway"]],
    },
    now,
  );
  const next = importBatch(
    session,
    {
      ...batch,
      events: [{ ...event, from: "beta", to: "alpha", status: 204 }],
    },
    now,
  );
  expect(next.analysis.graph.map((edge) => edge.state)).toEqual([
    "runtime-only",
    "unobserved",
  ]);
  expect(next.analysis.findings).toEqual([]);
});
test("reject duplicate identities, out-of-window bindings and excessive retention", () => {
  for (const fields of [
    { instances: [config.instances[0], config.instances[0]] },
    { expiresAt: now + 8 * 86400000 },
    { start: now - 86400001 },
    { instances: [{ id: "unknown", service: "missing", started: now }] },
  ])
    expect(() =>
      createSession({ ...config, ...fields }, init().staticScope, now),
    ).toThrow();
});

test("reject oversized documents, sensitive fields and repeated span IDs across batches", () => {
  const committed = importBatch(init(), batch, now);
  const distinct = { ...event, id: "other", spanId: "cc" };
  for (const entry of [
    { ...event, id: "another" },
    { ...distinct, route: "/status?token=CANARY" },
    { ...distinct, body: "CANARY" },
    { ...distinct, authorization: "CANARY" },
    { ...distinct, route: "x".repeat(1048577) },
  ]) {
    expect(() =>
      importBatch(
        committed,
        { ...batch, batchId: "second", events: [entry] },
        now,
      ),
    ).toThrow();
  }
  expect(committed.revision).toBe(1);
  expect(JSON.stringify(committed)).not.toContain("CANARY");
});
