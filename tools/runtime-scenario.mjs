// Synthetic examples. No application traffic is captured.
export function runtimeScenario(now = Date.now()) {
  const session = {
    schemaVersion: 1,
    synthetic: true,
    start: now - 60000,
    end: now,
    expiresAt: now + 3600000,
    instances: [
      ["frontend", "web"],
      ["backend", "api"],
      ["worker", null],
    ].map(([id, service]) => ({ id, service, started: now - 65000 })),
    thresholdMs: 200,
    allowed: [["frontend", "backend"]],
  };
  const events = Array.from({ length: 22 }, (_, i) => {
    const start = now - 50000 + i * 1000;
    return {
      id: "call" + i,
      traceId: "trace" + i,
      spanId: "span" + i,
      from: i === 21 ? "backend" : "frontend",
      to: i === 21 ? "worker" : "backend",
      port: i === 21 ? 7000 : 8080,
      method: "GET",
      route: "/status",
      status: i === 0 ? 503 : 200,
      start,
      end: start + (i < 3 ? 450 : 45),
    };
  });
  return {
    session,
    batch: {
      schemaVersion: 1,
      batchId: "synthetic",
      events,
      coverage: { sampling: null, dropped: 1, gaps: [[now - 1000, now]] },
    },
  };
}
