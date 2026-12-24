import type { FastifyInstance } from "fastify";
import type { ScanStorage } from "@stacksentry/storage";
import {
  createSession,
  importBatch,
  RuntimeError,
} from "@stacksentry/runtime-intelligence";
import type {
  RuntimeObservationSession,
  StaticScope,
} from "@stacksentry/runtime-intelligence";
import { investigate, prepareInvestigation } from "@stacksentry/investigation";
import type { InvestigationProvider } from "@stacksentry/investigation";
import { ApiError } from "./security.js";

function object(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new RuntimeError();
  return input as Record<string, unknown>;
}
function records(value: unknown) {
  return Array.isArray(value) ? (value as unknown[]).map(object) : [];
}
function project(system: unknown): StaticScope {
  const value = object(system);
  const entities = records(value.entities).filter((e) => e.kind === "SERVICE");
  if (entities.length > 256) throw new RuntimeError(413);
  const names = new Map<string, string>();
  const services: StaticScope["services"] = [];
  const deployments = records(object(value.infrastructure).deployments);
  for (const entity of entities) {
    const label = entity.label;
    if (
      typeof entity.id !== "string" ||
      typeof label !== "string" ||
      entities.filter((e) => e.label === label).length !== 1
    )
      continue;
    names.set(entity.id, label);
    const service = deployments.flatMap((d) =>
      records(d.services).filter(
        (s) => JSON.stringify(["service", d.file, s.name]) === entity.id,
      ),
    )[0];
    const ports = records(service?.ports);
    const port = ports[0];
    services.push({
      id: label,
      ...(ports.length === 1 &&
      port?.protocol === "tcp" &&
      typeof port.target === "number"
        ? { target: port.target }
        : {}),
    });
  }
  const links: StaticScope["links"] = [];
  for (const edge of records(value.relationships)) {
    if (edge.kind !== "COMMUNICATES_WITH" || edge.certainty !== "declared")
      continue;
    const a = names.get(String(edge.from)),
      b = names.get(String(edge.to));
    if (a && b) links.push([a, b]);
  }
  return { services, links };
}
type Params = { scan: string; id: string; event: string };
type Route = {
  Params: Params;
  Querystring: { offset?: string; limit?: string };
};
function page<T>(rows: T[], query: Route["Querystring"]) {
  const offset = Number(query.offset ?? 0),
    limit = Number(query.limit ?? 50);
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  )
    throw new RuntimeError();
  return {
    items: rows.slice(offset, offset + limit),
    total: rows.length,
    next: offset + limit < rows.length ? offset + limit : null,
  };
}
function summary(s: RuntimeObservationSession) {
  const {
    id,
    scanId,
    repositoryId,
    revision,
    synthetic,
    start,
    end,
    expiresAt,
    instances,
    thresholdMs,
    allowed,
  } = s;
  return {
    schemaVersion: 1,
    id,
    scanId,
    repositoryId,
    revision,
    synthetic,
    start,
    end,
    expiresAt,
    instances,
    thresholdMs,
    allowed,
    events: "eventCount" in s ? s.eventCount : s.events.length,
    findings: s.analysis.findings.length,
  };
}
export function registerRuntime(
  app: FastifyInstance,
  store: ScanStorage,
  authorize: (id: string) => void,
  provider?: InvestigationProvider,
) {
  let investigating = false;
  const base = "/api/v1/runtime/:scan/sessions",
    path = base + "/:id";
  function load({ scan, id }: Params, summaryOnly = false) {
    authorize(scan);
    const raw = store.readRuntime(scan, id, summaryOnly);
    if (!raw)
      throw new ApiError(404, "NOT_FOUND", "Unknown session for this scan.");
    const session = JSON.parse(raw) as RuntimeObservationSession;
    if (
      session.id !== id ||
      session.scanId !== scan ||
      session.repositoryId !== store.getScan(scan)?.repositoryId
    )
      throw new RuntimeError(403);
    if (session.expiresAt <= Date.now()) {
      store.deleteRuntime(scan, id);
      throw new RuntimeError(410);
    }
    return session;
  }
  const cleanup = setInterval(() => {
    try {
      store.purgeRuntime();
    } catch {
      app.log.error("Runtime retention cleanup failed.");
    }
  }, 60000);
  cleanup.unref();
  app.addHook("onClose", (_app, done) => {
    clearInterval(cleanup);
    done();
  });
  app.get<Route>(base, ({ params }) => {
    authorize(params.scan);
    return { items: store.runtimeIds(params.scan) };
  });
  app.post<Route>(base, ({ params, body }, reply) => {
    authorize(params.scan);
    const scan = store.getScan(params.scan);
    const input = object(body);
    if (
      scan?.status !== "COMPLETED" ||
      params.scan !== input.scanId ||
      scan.repositoryId !== input.repositoryId
    )
      throw new RuntimeError(403);
    const session = createSession(
      body,
      project(store.getSnapshot(params.scan)?.system),
    );
    store.purgeRuntime();
    store.saveRuntime(session);
    return reply.code(201).send(summary(session));
  });
  app.get<Route>(path, ({ params }) => summary(load(params, true)));
  app.post<Route>(
    path + "/batches",
    { bodyLimit: 1048576 },
    ({ params, body }) => {
      const session = load(params),
        next = importBatch(session, body);
      authorize(params.scan);
      if (session.expiresAt <= Date.now()) throw new RuntimeError(410);
      if (next !== session) store.saveRuntime(next);
      return summary(next);
    },
  );
  app.delete<Route>(path, ({ params }, reply) => {
    load(params, true);
    store.deleteRuntime(params.scan, params.id);
    return reply.code(204).send();
  });
  for (const kind of [
    "graph",
    "findings",
    "coverage",
    "comparison",
    "observations",
  ] as const) {
    app.get<Route>(path + "/" + kind, ({ params, query }) => {
      const s = load(params, kind !== "observations");
      if (kind === "coverage")
        return page(
          s.batches.map(({ coverage, count, id }) => ({
            id,
            count,
            ...coverage,
          })),
          query,
        );
      if (kind === "findings") return page(s.analysis.findings, query);
      if (kind === "observations") return page(s.events, query);
      return page(
        kind === "graph"
          ? s.analysis.graph.filter((e) => e.requests)
          : s.analysis.graph,
        query,
      );
    });
  }
  app.get<Route>(path + "/evidence/:event", ({ params }) => {
    const event = load(params).events.find((e) => e.id === params.event);
    if (!event) throw new RuntimeError(404);
    return { ...event, durationMs: event.end - event.start };
  });
  app.post<Route>(path + "/investigate", async ({ params, body }, reply) => {
    const s = load(params),
      input = object(body);
    if (!provider || provider.processing !== "local")
      throw new ApiError(
        403,
        "LOCAL_ONLY",
        "Configure a local model for runtime investigation.",
      );
    if (typeof input.question !== "string" || Object.keys(input).length !== 1)
      throw new RuntimeError();
    const question = input.question;
    if (investigating) throw new RuntimeError(429);
    const failures = s.analysis.graph.filter((edge) => edge.errors > 0);
    const correlated = s.analysis.graph.filter((e) => e.state === "correlated");
    const graph =
      /static|declar/iu.test(question) &&
      /observ/iu.test(question) &&
      correlated.length
        ? correlated
        : /fail|error/iu.test(question) && failures.length
          ? failures
          : s.analysis.graph.slice();
    if (/slow|latency|duration/iu.test(question))
      graph.sort((a, b) => (b.p95Ms ?? 0) - (a.p95Ms ?? 0));
    else if (/fail|error/iu.test(question))
      graph.sort((a, b) => b.errors - a.errors);
    const names = new Map<string, number>();
    function alias(name: string) {
      const n = names.get(name) ?? names.size + 1;
      names.set(name, n);
      return n;
    }
    for (const instance of s.instances) alias(instance.id);
    const observations = new Map(s.events.map((e) => [e.id, e]));
    const rows = graph.slice(0, 16).map((edge) => {
      const findings = s.analysis.findings.filter(
        (f) => f.from === edge.from && f.to === edge.to,
      );
      const eventId = findings[0]?.evidence ?? edge.evidence;
      const from = alias(edge.from),
        to = alias(edge.to);
      const basis =
        edge.state === "correlated"
          ? "declared and observed"
          : edge.state === "ambiguous"
            ? "ambiguous service mapping"
            : edge.state;
      return {
        ...(/ambiguous|mapping|relationship|rate|percentage/iu.test(question)
          ? {
              summary:
                "Pair " +
                from +
                " to " +
                to +
                " (" +
                basis +
                "): " +
                edge.requests +
                " requests, " +
                edge.errors +
                " errors" +
                (edge.errorRate === null
                  ? ""
                  : " (" + (edge.errorRate * 100).toFixed(2) + "%)"),
            }
          : {}),
        ...(/rate|percentage/iu.test(question)
          ? {
              errorPercent:
                edge.errorRate === null
                  ? null
                  : Number((edge.errorRate * 100).toFixed(2)),
            }
          : {}),
        ...(/target|port/iu.test(question)
          ? {
              declaredTarget:
                s.staticScope.services.find(
                  (service) =>
                    service.id ===
                    s.instances.find((i) => i.id === edge.to)?.service,
                )?.target ?? null,
              observedDestination: eventId
                ? (observations.get(eventId)?.port ?? null)
                : null,
            }
          : {}),
        sampleStatus: eventId
          ? (observations.get(eventId)?.status ?? null)
          : null,
        incomplete: s.batches.some(
          (b) =>
            b.coverage.sampling !== 1 ||
            b.coverage.dropped > 0 ||
            b.coverage.gaps.length > 0,
        ),
        requests: edge.requests,
        errors: edge.errors,
        state: edge.state,
        medianMs: edge.medianMs,
        p95Ms: edge.p95Ms,
        from,
        to,
        eventId,
        rules: findings.map((f) => f.rule),
      };
    });
    const controller = new AbortController();
    reply.raw.once("close", () => controller.abort());
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(65000),
    ]);
    const prepared = prepareInvestigation(
      {
        scanId: s.scanId,
        snapshot: {
          schemaVersion: 1,
          report: { status: "completed" },
          graph: null,
          findings: [],
          evidence: [],
        },
        graph: null,
        runtime: { synthetic: s.synthetic, rows },
      },
      { category: "diagnostic", question },
      signal,
    );
    investigating = true;
    const answer = await investigate(provider, prepared, signal).finally(() => {
      investigating = false;
    });
    if (load(params, true).revision !== s.revision) throw new RuntimeError(409);
    return {
      answer,
      model: provider.model,
      aliases: [...names.entries()],
      truncated: graph.length > rows.length,
    };
  });
}
