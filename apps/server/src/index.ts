import { registerRuntime } from "./runtime.js";
import { RuntimeError } from "@stacksentry/runtime-intelligence";
import { registerRemediation } from "./remediation.js";
import Fastify from "fastify";
import { InvestigationError } from "@stacksentry/investigation";
import type { InvestigationProvider } from "@stacksentry/investigation";
import { breadthFirst, impact } from "@stacksentry/graph";
import type { ArchitectureGraph, GraphNode } from "@stacksentry/graph";
import { StorageError } from "@stacksentry/storage";
import type {
  ScanConfiguration,
  ScanHistoryOptions,
  ScanSnapshot,
  ScanStorage,
} from "@stacksentry/storage";
import type { ScanScheduler } from "@stacksentry/jobs";
import { registerEvents } from "./events.js";
import {
  readArchitecturePolicy,
  observe,
  review,
  publicFile,
} from "@stacksentry/core";
import type { ReviewInput } from "@stacksentry/core";
import { restoreGraph } from "./graph-view.js";
import { registerInvestigations } from "./investigations.js";
import { registerMonitoring, RepositoryMonitoring } from "./monitoring.js";
import { compareSnapshots } from "./snapshot-comparison.js";
import { registerSystemView } from "./system-view.js";
import { ApiError, checkToken, localDirectory, within } from "./security.js";
import * as schema from "./schemas.js";

import { registerGitReview } from "./git-review.js";
const api = "/api/v1";
type Id = { id: string };
type NodeId = Id & { nodeId: string };
type Page = { limit?: number; offset?: number };

export interface LocalApiOptions {
  storage: ScanStorage;
  jobs: ScanScheduler;
  token: string;
  allowedRoots: readonly string[];
  demoRoot?: string;
  enableGit?: boolean;
  port: number;
  investigationProvider?: InvestigationProvider;
  investigationContextBytes?: number;
}

export function createLocalApi({
  storage,
  jobs,
  token,
  allowedRoots,
  demoRoot,
  enableGit = false,
  port,
  investigationProvider,
  investigationContextBytes = 12_000,
}: LocalApiOptions) {
  if (
    !/^[a-f0-9]{64}$/u.test(token) ||
    !Number.isInteger(port) ||
    port < 0 ||
    port > 65535 ||
    allowedRoots.length > 32 ||
    !Number.isInteger(investigationContextBytes) ||
    investigationContextBytes < 1024 ||
    investigationContextBytes > 32_000
  ) {
    throw new Error("Invalid local API configuration.");
  }
  const key = Buffer.from(token);
  const roots = allowedRoots.map(localDirectory);
  const app = Fastify({
    logger: false,
    trustProxy: false,
    bodyLimit: 16_384,
    connectionTimeout: 30_000,
    routerOptions: { maxParamLength: 8192 },
    ajv: { customOptions: { removeAdditional: false } },
  });
  app.addHook("onRequest", (request, reply, done) => {
    reply
      .header("Cache-Control", "no-store")
      .header("X-Content-Type-Options", "nosniff");
    const address = app.server.address();
    const host = `127.0.0.1:${typeof address === "object" && address ? address.port : port}`;
    if (
      request.headers.host !== host ||
      (request.headers.origin && request.headers.origin !== `http://${host}`) ||
      request.headers["sec-fetch-site"] === "cross-site"
    ) {
      done(
        new ApiError(
          403,
          "ORIGIN_DENIED",
          "Request did not originate in an authorized local context.",
        ),
      );
    } else if (
      request.url.split("?")[0] !== `${api}/health` &&
      !(
        request.method === "GET" &&
        (request.url === "/" ||
          /^\/assets\/[a-z\d_-]+\.(?:js|css)$/iu.test(request.url))
      ) &&
      !checkToken(key, request.headers.authorization)
    ) {
      done(
        new ApiError(401, "UNAUTHORIZED", "A local bearer token is required."),
      );
    } else done();
  });

  app.setErrorHandler((error, _request, reply) => {
    let safe: ApiError;
    const status =
      error instanceof Error && "statusCode" in error
        ? error.statusCode
        : undefined;
    if (error instanceof ApiError) safe = error;
    else if (error instanceof RuntimeError)
      safe = new ApiError(error.status, "RUNTIME_INVALID", error.message);
    else if (error instanceof InvestigationError) {
      const statuses = {
        INVALID: 400,
        UNAVAILABLE: 503,
        PROVIDER: 502,
        TIMEOUT: 504,
        CANCELLED: 409,
        RESPONSE: 502,
        DISCLOSURE: 403,
        CAPACITY: 429,
      };
      safe = new ApiError(statuses[error.code], error.code, error.message);
    } else if (error instanceof StorageError) {
      const statuses = {
        INVALID: 400,
        NOT_FOUND: 404,
        CONFLICT: 409,
        CAPACITY: 429,
        CLOSED: 503,
        DATABASE: 500,
      };
      safe = new ApiError(statuses[error.code], error.code, error.message);
    } else if (status === 413)
      safe = new ApiError(413, "BODY_LIMIT", "Request body exceeds the limit.");
    else if (
      status === 400 ||
      status === 415 ||
      (error instanceof Error && "validation" in error)
    ) {
      safe = new ApiError(
        status === 415 ? 415 : 400,
        "INVALID_REQUEST",
        "Request did not match the API contract.",
      );
    } else safe = new ApiError(500, "INTERNAL", "Local API operation failed.");
    return reply
      .code(safe.status)
      .send({ error: { code: safe.code, message: safe.message } });
  });
  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({
      error: { code: "NOT_FOUND", message: "API route was not found." },
    }),
  );
  app.addHook("onClose", async () => {
    await jobs.stop();
  });
  app.addHook("onSend", (_request, reply, payload, done) => {
    if (
      typeof payload === "string" &&
      Buffer.byteLength(payload) > 2 * 1024 ** 2
    ) {
      reply.code(413).type("application/json");
      done(
        null,
        JSON.stringify({
          error: {
            code: "RESPONSE_LIMIT",
            message: "Request a smaller result page.",
          },
        }),
      );
    } else done(null, payload);
  });

  function storedScan(id: string) {
    const scan = storage.getScan(id);
    if (!scan) throw new ApiError(404, "NOT_FOUND", "Scan was not found.");
    return scan;
  }
  function snapshot(id: string): ScanSnapshot {
    storedScan(id);
    const value = storage.getSnapshot(id);
    if (!value)
      throw new ApiError(
        404,
        "RESULT_UNAVAILABLE",
        "This scan has no stored result.",
      );
    return value;
  }
  let cached:
    { id: string; graph: ArchitectureGraph; nodes: GraphNode[] } | undefined;
  function graph(id: string): ArchitectureGraph {
    storedScan(id);
    if (cached?.id === id) return cached.graph;
    const value = restoreGraph(snapshot(id));
    const nodes = [...value.serialize().nodes];
    const priority = (node: GraphNode) =>
      node.kind === "PACKAGE" ? 0 : node.kind === "MODULE" ? 1 : 2;
    nodes.sort((left, right) => priority(left) - priority(right));
    cached = { id, graph: value, nodes };
    return value;
  }

  function authorizeInvestigation(id: string): void {
    const scan = storedScan(id);
    const repo = storage.getRepository(scan.repositoryId);
    if (!repo || !roots.some((root) => within(root, repo.root)))
      throw new ApiError(
        403,
        "PATH_DENIED",
        "This scan is outside the currently authorized repository roots.",
      );
  }
  function authorizeLocal(id: string) {
    authorizeInvestigation(id);
    const repo = storage.getRepository(storedScan(id).repositoryId);
    if (!repo || localDirectory(repo.root) !== repo.root)
      throw new ApiError(
        403,
        "PATH_DENIED",
        "Reauthorize the original directory.",
      );
  }
  app.get<{ Params: Id; Querystring: { file?: string } }>(
    api + "/scans/:id/review",
    {
      schema: {
        params: schema.idParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            file: { type: "string", minLength: 1, maxLength: 360 },
          },
        },
      },
    },
    ({ params: { id }, query: { file } }) => {
      authorizeLocal(id);
      const { repositoryId } = storedScan(id);
      if (storage.listScans({ repositoryId, limit: 1 })[0]?.id !== id)
        throw new ApiError(409, "CONFLICT", "Rescan to use current evidence.");
      const value = snapshot(id);
      const data = observe({
        status: value.report.status,
        graph: restoreGraph(value).serialize(),
        findings: value.findings as unknown as ReviewInput["findings"],
        evidence: value.evidence as unknown as ReviewInput["evidence"],
        ...(value.system
          ? { system: value.system as NonNullable<ReviewInput["system"]> }
          : {}),
      });
      if (file && (publicFile(file) !== file || !data.modules.has(file)))
        throw new ApiError(409, "CONFLICT", "Select an analyzed module.");
      const result = review(data, undefined, file ? [file] : []);
      if (result.findings.length > 200) {
        result.coverage = "partial";
        result.findings.length = 200;
      }
      return result;
    },
  );
  app.post<{ Params: Id; Body: { consent: true } }>(
    api + "/scans/:id/policy-review",
    {
      schema: {
        params: schema.idParams,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["consent"],
          properties: { consent: { const: true } },
        },
      },
    },
    async ({ params: { id } }) => {
      authorizeLocal(id);
      const { repositoryId } = storedScan(id);
      const repo = storage.getRepository(repositoryId);
      if (!repo || storage.listScans({ repositoryId, limit: 1 })[0]?.id !== id)
        throw new ApiError(409, "CONFLICT", "Select the latest scan.");
      const fingerprints: unknown = snapshot(id).fingerprints;
      const source = Array.isArray(fingerprints)
        ? (
            fingerprints as { path: string; identity: string; sha256: string }[]
          ).find((f) => f.path === "stacksentry.config.json")
        : undefined;
      if (!source) throw new ApiError(404, "NO_POLICY", "Policy unavailable.");
      let current = false;
      const policy = await readArchitecturePolicy(
        repo.root,
        [source.path],
        undefined,
        (f) => {
          current =
            f.identity === source.identity && f.sha256 === source.sha256;
        },
      );
      if (!current || policy.invalid)
        throw new ApiError(409, "CONFLICT", "Policy changed or invalid.");
      return {
        rules: policy.rules ?? [],
        forbidden: policy.forbidden,
        contracts: policy.environmentContracts,
      };
    },
  );
  registerRemediation(app, storage, authorizeLocal);
  registerRuntime(app, storage, authorizeLocal, investigationProvider);
  registerSystemView(
    app,
    (id) => {
      authorizeInvestigation(id);
      return snapshot(id);
    },
    graph,
  );
  const monitoring = new RepositoryMonitoring(storage, jobs, (id) => {
    const repository = storage.getRepository(id);
    if (!repository)
      throw new ApiError(
        404,
        "NOT_FOUND",
        "Repository registration was not found.",
      );
    if (!roots.some((root) => within(root, repository.root)))
      throw new ApiError(
        403,
        "PATH_DENIED",
        "Repository is outside the currently authorized roots.",
      );
    return repository;
  });
  app.get(api + "/workspace", (_request, reply) =>
    reply.header("Cache-Control", "no-store").send({
      roots,
      enableGit,
      demo: demoRoot && roots.includes(demoRoot) ? demoRoot : null,
    }),
  );
  if (enableGit)
    registerGitReview(app, (id) => {
      const repo = storage.getRepository(id);
      if (
        !repo ||
        !roots.some((root) => within(root, repo.root)) ||
        localDirectory(repo.root) !== repo.root
      )
        throw new ApiError(403, "PATH_DENIED", "Reauthorize the repository.");
      return repo.root;
    });
  registerMonitoring(app, monitoring);
  app.addHook("preClose", (done) => {
    monitoring.close();
    done();
  });
  app.get<{
    Params: Id;
    Querystring: { target: string; offset?: number; limit?: number };
  }>(
    `${api}/scans/:id/compare`,
    { schema: { params: schema.idParams, querystring: schema.comparison } },
    ({ params, query }) => {
      const left = storedScan(params.id);
      const right = storedScan(query.target);
      authorizeInvestigation(left.id);
      authorizeInvestigation(right.id);
      if (left.repositoryId !== right.repositoryId)
        throw new ApiError(
          409,
          "DIFFERENT_REPOSITORIES",
          "Snapshots must belong to the same repository.",
        );
      return {
        schemaVersion: 1,
        before: left.id,
        after: right.id,
        ...compareSnapshots(
          storage.getSnapshot(left.id),
          storage.getSnapshot(right.id),
          query.offset ?? 0,
          query.limit ?? 20,
        ),
      };
    },
  );
  registerInvestigations(
    app,
    investigationProvider,
    authorizeInvestigation,
    (scanId) => {
      authorizeInvestigation(scanId);
      const value = snapshot(scanId);
      return {
        scanId,
        snapshot: value,
        graph: value.graph ? graph(scanId) : null,
      };
    },
    investigationContextBytes,
    (before, after) => {
      authorizeInvestigation(before);
      authorizeInvestigation(after);
      if (
        before === after ||
        storedScan(before).repositoryId !== storedScan(after).repositoryId
      )
        throw new ApiError(
          409,
          "COMPARISON_SCOPE",
          "Choose distinct snapshots from one repository.",
        );
      const diff = compareSnapshots(
        storage.getSnapshot(before),
        storage.getSnapshot(after),
        0,
        1,
      );
      if (diff.status !== "complete")
        throw new ApiError(409, "INCOMPLETE_COMPARISON", diff.reason);
      return Object.fromEntries(
        Object.entries(diff.groups).map(([name, group]) => [
          name,
          group.counts,
        ]),
      );
    },
  );

  app.get(`${api}/operations`, () => jobs.metrics());
  app.get(`${api}/health`, () => ({
    status: jobs.failed ? "degraded" : "ok",
    version: 1,
  }));
  app.get<{ Querystring: Page }>(
    `${api}/repositories`,
    { schema: { querystring: schema.page } },
    (request) => {
      const { limit = 50, offset = 0 } = request.query;
      return { items: storage.listRepositories(limit, offset) };
    },
  );
  app.post<{ Body: { root: string } }>(
    `${api}/repositories`,
    { schema: { body: schema.register } },
    (request, reply) => {
      const root = localDirectory(request.body.root);
      if (!roots.some((allowed) => within(allowed, root))) {
        throw new ApiError(
          403,
          "PATH_DENIED",
          "Repository path is outside the configured local roots.",
        );
      }
      return reply.code(201).send(storage.registerRepository(root));
    },
  );
  app.get<{ Params: Id }>(
    `${api}/repositories/:id`,
    { schema: { params: schema.idParams } },
    (request) => {
      const repo = storage.getRepository(request.params.id);
      if (!repo)
        throw new ApiError(
          404,
          "NOT_FOUND",
          "Repository registration was not found.",
        );
      return repo;
    },
  );
  app.delete<{ Params: Id }>(
    `${api}/repositories/:id`,
    { schema: { params: schema.idParams } },
    (request, reply) => {
      const { id } = request.params;
      if (!storage.getRepository(id))
        throw new ApiError(
          404,
          "NOT_FOUND",
          "Repository registration was not found.",
        );
      if (!storage.deleteRepository(id))
        throw new ApiError(409, "CONFLICT", "Repository has an active scan.");
      jobs.forgetRepository(id);
      monitoring.stop(id);
      cached = undefined;
      return reply.code(204).send();
    },
  );
  app.get<{ Querystring: ScanHistoryOptions }>(
    `${api}/scans`,
    { schema: { querystring: schema.history } },
    (request) => {
      const items = storage.listScans(request.query);
      const limit = request.query.limit ?? 50;
      return {
        items,
        nextBefore:
          items.length === limit ? (items.at(-1)?.sequence ?? null) : null,
      };
    },
  );
  app.post<{
    Body: { repositoryId: string } & ScanConfiguration;
  }>(`${api}/scans`, { schema: { body: schema.submit } }, (request, reply) => {
    const { repositoryId, ...configuration } = request.body;
    const repo = storage.getRepository(repositoryId);
    if (!repo)
      throw new ApiError(
        404,
        "NOT_FOUND",
        "Repository registration was not found.",
      );
    const root = localDirectory(repo.root);
    if (!roots.some((allowed) => within(allowed, root)))
      throw new ApiError(
        403,
        "PATH_DENIED",
        "Repository path is no longer authorized.",
      );
    const job = jobs.submit(repositoryId, configuration);
    return reply
      .code(202)
      .header("Location", `${api}/scans/${job.id}`)
      .send(job);
  });
  app.get<{ Params: Id }>(
    `${api}/scans/:id`,
    { schema: { params: schema.idParams } },
    ({ params }) => storedScan(params.id),
  );
  app.post<{ Params: Id }>(
    `${api}/scans/:id/cancel`,
    { schema: { params: schema.idParams } },
    ({ params }, reply) => {
      storedScan(params.id);
      if (!jobs.cancel(params.id))
        throw new ApiError(
          409,
          "CONFLICT",
          "Scan cannot be cancelled in its current state.",
        );
      return reply.code(202).send(storedScan(params.id));
    },
  );
  app.delete<{ Params: Id }>(
    `${api}/scans/:id`,
    { schema: { params: schema.idParams } },
    ({ params }, reply) => {
      storedScan(params.id);
      if (!storage.deleteScan(params.id))
        throw new ApiError(409, "CONFLICT", "Active scans cannot be deleted.");
      if (cached?.id === params.id) cached = undefined;
      return reply.code(204).send();
    },
  );
  app.get<{ Params: Id }>(
    `${api}/scans/:id/report`,
    { schema: { params: schema.idParams } },
    ({ params }) => {
      const value = snapshot(params.id);
      return { schemaVersion: value.schemaVersion, report: value.report };
    },
  );
  app.get<{ Params: Id; Querystring: Page }>(
    `${api}/scans/:id/graph`,
    { schema: { params: schema.idParams, querystring: schema.page } },
    ({ params, query }) => {
      const { offset = 0, limit = 50 } = query;
      const value = graph(params.id).serialize();
      const nodes = (cached?.nodes ?? value.nodes).slice(
        offset,
        offset + limit,
      );
      const ids = new Set(nodes.map(({ id }) => id));
      const edges = [];
      for (const edge of value.edges) {
        if (ids.has(edge.from) && ids.has(edge.to)) edges.push(edge);
        if (edges.length === 500) break;
      }
      const references = new Set(edges.flatMap((edge) => edge.evidence));
      const evidence = value.evidence
        .filter(({ id }) => references.has(id))
        .slice(0, 500);
      return {
        schemaVersion: value.schemaVersion,
        status: value.status,
        nodes,
        edges,
        evidence,
        evidenceTruncated: evidence.length < references.size,
        totals: { nodes: value.nodes.length, edges: value.edges.length },
        truncated:
          nodes.length < value.nodes.length ||
          edges.length < value.edges.length,
      };
    },
  );
  app.get<{
    Params: Id;
    Querystring: Page & {
      severity?: string;
      certainty?: string;
      findingId?: string;
    };
  }>(
    `${api}/scans/:id/findings`,
    { schema: { params: schema.idParams, querystring: schema.findings } },
    ({ params, query }) => {
      const { offset = 0, limit = 50, severity, certainty, findingId } = query;
      const value = snapshot(params.id);
      const filtered = value.findings.filter(
        (entry) =>
          (!severity || severity === entry.severity) &&
          (!certainty || certainty === entry.certainty) &&
          (!findingId || findingId === entry.id),
      );
      const items = filtered.slice(offset, offset + limit);
      const references = new Set(items.flatMap(({ evidence }) => evidence));
      const evidence = value.evidence
        .filter(({ id }) => references.has(id))
        .slice(0, 500);
      return {
        items,
        total: filtered.length,
        evidence,
        evidenceTruncated: evidence.length < references.size,
      };
    },
  );
  for (const suffix of [
    "",
    "/dependencies",
    "/dependents",
    "/impact",
    "/transitive",
    "/cycles",
  ] as const) {
    app.get<{
      Params: NodeId;
      Querystring: { limit?: number; includeTypeOnly?: boolean };
    }>(
      `${api}/scans/:id/nodes/:nodeId${suffix}`,
      { schema: { params: schema.nodeParams, querystring: schema.traversal } },
      ({ params, query }) => {
        const value = graph(params.id);
        const node = value.node(params.nodeId);
        if (!node)
          throw new ApiError(404, "NOT_FOUND", "Graph node was not found.");
        const { limit = 50, includeTypeOnly = true } = query;
        if (suffix === "/transitive") {
          const { distances, predecessor, truncated } = breadthFirst(
            value,
            params.nodeId,
            { maxVisited: limit + 1, includeTypeOnly },
          );
          const dependencies = [...distances]
            .filter(([id]) => id !== params.nodeId)
            .map(([id, distance]) => ({
              id,
              distance,
              via: predecessor.get(id)?.edge ?? null,
            }));
          const dependents = impact(value, params.nodeId, {
            maxVisited: limit + 1,
            includeTypeOnly,
          });
          return {
            dependencies,
            dependents: dependents.affected,
            truncated: truncated || dependents.truncated,
          };
        }
        if (suffix === "/cycles") {
          const cycles = snapshot(params.id).findings.filter(
            (finding) =>
              (finding.ruleId === "circular-modules" ||
                finding.ruleId === "workspace-package-cycle") &&
              finding.entities.includes(params.nodeId),
          );
          return {
            items: cycles.slice(0, limit),
            truncated: cycles.length > limit,
          };
        }
        if (suffix === "/impact")
          return impact(value, params.nodeId, {
            maxVisited: limit + 1,
            includeTypeOnly,
          });
        if (suffix === "") return node;
        const all =
          suffix === "/dependencies"
            ? value.directDependencies(params.nodeId, { includeTypeOnly })
            : value.directDependents(params.nodeId, { includeTypeOnly });
        const edges = all.slice(0, limit);
        const references = new Set(edges.flatMap((edge) => edge.evidence));
        const evidence = value
          .serialize()
          .evidence.filter(({ id }) => references.has(id))
          .slice(0, 500);
        return {
          edges,
          truncated: all.length > limit,
          evidence,
          evidenceTruncated: evidence.length < references.size,
        };
      },
    );
  }
  registerEvents(app, storage, jobs);
  return app;
}
