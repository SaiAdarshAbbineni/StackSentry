import type { SystemModel } from "@stacksentry/core";
import type { ScanSnapshot } from "@stacksentry/storage";
import { impact, shortestPath } from "@stacksentry/graph";
import type { ArchitectureGraph } from "@stacksentry/graph";
import type { FastifyInstance } from "fastify";
import { ApiError } from "./security.js";
import { idParams } from "./schemas.js";

export function systemValue(snapshot: ScanSnapshot): SystemModel | undefined {
  // The storage boundary validates the system schema and cross-references.
  return snapshot.system as SystemModel | undefined;
}

const id = { type: "string", minLength: 1, maxLength: 4096 };
const paging = {
  offset: { type: "integer", minimum: 0, maximum: 100_000 },
  limit: { type: "integer", minimum: 1, maximum: 50 },
};
function query(properties: object, required: string[] = []) {
  return {
    params: idParams,
    querystring: {
      type: "object",
      additionalProperties: false,
      properties,
      required,
    },
  };
}
function page<T>(items: readonly T[], offset = 0, limit = 25) {
  return {
    items: items.slice(offset, offset + limit),
    total: items.length,
    next: offset + limit < items.length ? offset + limit : null,
  };
}
type Params = { id: string };
type Paging = { offset?: number; limit?: number };

export function registerSystemView(
  app: FastifyInstance,
  load: (scan: string) => ScanSnapshot,
  graph: (scan: string) => ArchitectureGraph,
): void {
  const prefix = "/api/v1/scans/:id/system";
  function read(scan: string) {
    const snapshot = load(scan);
    const system = systemValue(snapshot);
    if (!system)
      throw new ApiError(
        404,
        "SYSTEM_UNAVAILABLE",
        "This historical scan predates the system view.",
      );
    return { snapshot, system };
  }
  app.get<{
    Params: Params;
    Querystring: Paging & { kind?: string; search?: string };
  }>(
    prefix + "/advanced",
    {
      schema: query({
        ...paging,
        kind: {
          type: "string",
          enum: [
            "module",
            "symbol",
            "client",
            "endpoint",
            "adapter",
            "database",
            "configuration",
            "policy",
            "metric",
          ],
        },
        search: { type: "string", maxLength: 120 },
      }),
    },
    ({ params, query }) => {
      const { system } = read(params.id);
      const advanced = system.advanced;
      if (!advanced)
        throw new ApiError(
          404,
          "ADVANCED_UNAVAILABLE",
          "Run a fresh scan for advanced observations.",
        );
      const term = query.search?.toLowerCase();
      const rows = advanced.rows.filter(
        (r) =>
          (!query.kind || r.kind === query.kind) &&
          (!term ||
            [r.label, r.target, r.file].some((s) =>
              s.toLowerCase().includes(term),
            )),
      );
      return {
        schemaVersion: 1,
        partial: advanced.partial || system.status !== "completed",
        ...page(rows, query.offset, query.limit),
      };
    },
  );
  app.get<{ Params: Params; Querystring: Paging & { parent?: string } }>(
    prefix,
    {
      schema: query({ ...paging, parent: id }),
    },
    ({ params, query }) => {
      const { system, snapshot } = read(params.id);
      const parent = system.entities.find(
        (entry) => entry.id === (query.parent ?? "system"),
      );
      if (!parent)
        throw new ApiError(
          404,
          "SYSTEM_ENTITY_NOT_FOUND",
          "Architecture entity was not found.",
        );
      const children = new Set(
        system.entities.flatMap((entry) => entry.parent ?? []),
      );
      const references = new Set(parent.evidence);
      return {
        schemaVersion: system.schemaVersion,
        status: system.status,
        warnings: system.warnings,
        parent,
        entityCount: system.entities.length,
        relationshipCount: system.relationships.length,
        findingCount: system.findings.length,
        sources: system.sources.filter((entry) => references.has(entry.id)),
        evidence: snapshot.evidence.filter((entry) => references.has(entry.id)),
        ...page(
          system.entities
            .filter((entry) => entry.parent === parent.id)
            .map((entry) => ({
              ...entry,
              expandable: children.has(entry.id),
            })),
          query.offset,
          query.limit,
        ),
      };
    },
  );
  app.get<{ Params: Params; Querystring: Paging & { entity?: string } }>(
    prefix + "/relationships",
    {
      schema: query({ ...paging, entity: id }),
    },
    ({ params, query }) => {
      const { system } = read(params.id);
      const result = page(
        system.relationships.filter(
          (edge) =>
            edge.kind !== "CONTAINS" &&
            (query.entity === undefined ||
              edge.from === query.entity ||
              edge.to === query.entity),
        ),
        query.offset,
        query.limit,
      );
      const names = new Map(
        system.entities.map((item) => [item.id, item.label]),
      );
      return {
        ...result,
        items: result.items.map((edge) => ({
          ...edge,
          fromLabel: names.get(edge.from),
          toLabel: names.get(edge.to),
        })),
      };
    },
  );
  app.get<{
    Params: Params;
    Querystring: Paging & {
      term?: string;
      level?: string;
      confidence?: string;
      category?: string;
    };
  }>(
    prefix + "/findings",
    {
      schema: query({
        ...paging,
        term: { type: "string", maxLength: 100 },
        level: id,
        confidence: id,
        category: id,
      }),
    },
    ({ params, query }) => {
      const { system } = read(params.id);
      const entities = new Map(system.entities.map((e) => [e.id, e.label]));
      const matches = system.findings.filter(
        (f) =>
          (!query.category || f.ruleId.startsWith(query.category)) &&
          (!query.level || query.level === f.severity) &&
          (!query.confidence || query.confidence === f.certainty) &&
          (!query.term ||
            [f.title, f.ruleId, ...f.entities.map((k) => entities.get(k))]
              .join(" ")
              .toLowerCase()
              .includes(query.term.toLowerCase())),
      );
      return {
        ...page(matches, query.offset, query.limit),
        partial: system.status !== "completed" || !!system.advanced?.partial,
        counts: ["error", "warning", "info"].map(
          (k) => matches.filter((f) => f.severity === k).length,
        ),
      };
    },
  );
  app.get<{ Params: Params; Querystring: { file?: string } }>(
    prefix + "/infrastructure",
    {
      schema: query({ file: id }),
    },
    ({ params, query }) => {
      const { infrastructure, deployment, entities } = read(params.id).system;
      return {
        files: [
          ...new Set([
            ...[
              ...infrastructure.deployments,
              ...infrastructure.dockerfiles,
            ].map(({ file }) => file),
            ...(deployment ? [deployment.file] : []),
          ]),
        ],
        deployment: infrastructure.deployments.find(
          ({ file }) => file === query.file,
        ),
        dockerfile: infrastructure.dockerfiles.find(
          ({ file }) => file === query.file,
        ),
        selected:
          deployment?.file === query.file && deployment !== undefined
            ? {
                ...deployment,
                services: deployment.services.map((service) => ({
                  ...service,
                  moduleLabel: entities.find(({ id }) => id === service.module)
                    ?.label,
                })),
              }
            : undefined,
        warnings: infrastructure.warnings,
      };
    },
  );
  app.get<{ Params: Params; Querystring: { finding: string } }>(
    prefix + "/context",
    {
      schema: query({ finding: id }, ["finding"]),
    },
    ({ params, query }) => {
      const { snapshot, system } = read(params.id);
      const finding = system.findings.find(
        (entry) => entry.id === query.finding,
      );
      if (!finding)
        throw new ApiError(
          404,
          "SYSTEM_FINDING_NOT_FOUND",
          "Architecture finding was not found.",
        );
      const entities = new Set(finding.entities);
      const evidence = new Set(finding.evidence);
      const relationships = system.relationships.filter(
        (edge) =>
          edge.kind !== "CONTAINS" &&
          (entities.has(edge.from) || entities.has(edge.to)),
      );
      const selected = system.entities.filter((entity) =>
        entities.has(entity.id),
      );
      const details = selected
        .flatMap(({ graphId }) => graphId ?? [])
        .slice(0, 2);
      const detailed =
        details.length && snapshot.graph ? graph(params.id) : undefined;
      const path =
        detailed && details[0] && details[1]
          ? shortestPath(detailed, details[0], details[1], { maxVisited: 64 })
          : undefined;
      const affected =
        detailed && details[0]
          ? impact(detailed, details[0], { maxVisited: 64 })
          : undefined;
      return {
        finding,
        entities: selected,
        configuration: system.sources.filter((entry) => evidence.has(entry.id)),
        source: snapshot.evidence.filter((entry) => evidence.has(entry.id)),
        relationships: relationships.slice(0, 20),
        ...(path ? { dependencyPath: path.nodes?.slice(0, 16) ?? [] } : {}),
        ...(affected
          ? { potentialImpact: affected.affected.slice(0, 16) }
          : {}),
        truncated:
          relationships.length > 20 ||
          path?.truncated === true ||
          affected?.truncated === true ||
          (affected?.affected.length ?? 0) > 16 ||
          (path?.nodes?.length ?? 0) > 16,
        related: system.findings
          .filter(
            (entry) =>
              entry.id !== finding.id &&
              entry.entities.some((id) => entities.has(id)),
          )
          .slice(0, 10),
        limitations: [
          "Related observations are static. The runtime cause is unknown.",
        ],
      };
    },
  );
}
