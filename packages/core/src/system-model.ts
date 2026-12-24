import { expressRoutes, matchesPath } from "@stacksentry/static-analysis";
import { advanced } from "./advanced.js";
import type { GraphSnapshot } from "@stacksentry/graph";
import type { StaticAnalysisResult } from "@stacksentry/static-analysis";
import type { Infrastructure, Position } from "./infrastructure.js";
import type { ArchitecturePolicy } from "./system-policy.js";
import { deploymentModel } from "./deployment-model.js";
import {
  composeFindings,
  environmentFindings,
  policyFindings,
} from "./system-rules.js";

import { locationId, systemKey } from "./system-types.js";
import type {
  SystemEntity,
  SystemModel,
  SystemRelationship,
} from "./system-types.js";

const systemId = "system";
export function deriveSystem(
  graph: GraphSnapshot,
  analysis: StaticAnalysisResult,
  infrastructure: Infrastructure,
  policy: ArchitecturePolicy,
  signal?: AbortSignal,
): SystemModel {
  const started = performance.now();
  const entities = new Map<string, SystemEntity>();
  const relationships = new Map<string, SystemRelationship>();
  const sources = new Map<string, Position & { id: string }>();
  const graphEvidence = new Set(graph.evidence.map(({ id }) => id));
  const warnings = new Set<string>(
    infrastructure.warnings.map(({ code }) => code),
  );
  if (policy.invalid) warnings.add("POLICY_UNSUPPORTED");
  function source(position: Position) {
    const id = locationId(position);
    if (sources.size < 16_000 || sources.has(id))
      sources.set(id, { ...position, id });
    else warnings.add("SYSTEM_EVIDENCE_LIMIT");
    return id;
  }
  const isEvidence = (id: string) => graphEvidence.has(id) || sources.has(id);
  function add(entity: SystemEntity) {
    if (entities.size >= 12000) {
      warnings.add("SYSTEM_ENTITY_LIMIT");
      return;
    }
    entities.set(entity.id, {
      ...entity,
      evidence: entity.evidence.filter(isEvidence).slice(0, 12),
    });
  }
  function connect(
    kind: SystemRelationship["kind"],
    from: string,
    to: string,
    certainty: SystemRelationship["certainty"],
    evidence: readonly string[],
  ) {
    if (from === to || !entities.has(from) || !entities.has(to)) return;
    const id = systemKey(kind, from, to);
    let edge = relationships.get(id);
    if (!edge) {
      if (relationships.size >= 16000) {
        warnings.add("SYSTEM_RELATIONSHIP_LIMIT");
        return;
      }
      edge = { id, kind, from, to, certainty, evidence: [], count: 0 };
      relationships.set(id, edge);
    }
    edge.count++;
    for (const id of evidence) {
      if (!isEvidence(id) || edge.evidence.includes(id)) continue;
      if (edge.evidence.length < 12) edge.evidence.push(id);
      else edge.evidenceTruncated = true;
    }
  }
  add({
    id: systemId,
    kind: "SYSTEM",
    label: "Repository system",
    parent: null,
    observation: "static",
    evidence: [],
  });
  const parents = new Map<string, string>();
  const detailEvidence = new Map<string, readonly string[]>();
  const detailNodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const detailPositions = new Map<string, string>();
  for (const edge of graph.edges) {
    if (signal?.aborted) break;
    if (edge.kind === "CONTAINS") parents.set(edge.to, edge.from);
    if (
      [
        "DECLARES",
        "DEFINES_ENDPOINT",
        "REFERENCES_ENDPOINT",
        "REFERENCES_CONFIGURATION",
      ].includes(edge.kind)
    ) {
      parents.set(edge.to, edge.from);
      detailEvidence.set(edge.to, edge.evidence);
    }
  }
  for (const item of graph.evidence)
    if (item.kind === "source") {
      const { file, start, category } = item.source;
      detailPositions.set(
        systemKey(file, String(start.line), String(start.column), category),
        item.id,
      );
    }
  function observed(position: Position, category: string) {
    return detailPositions.get(
      systemKey(
        position.file,
        String(position.line),
        String(position.column),
        category,
      ),
    );
  }
  const moduleIds = new Map<string, string>();
  for (const node of graph.nodes) {
    if (signal?.aborted) break;
    if (node.kind === "REPOSITORY") continue;
    const label =
      node.kind === "API_ENDPOINT"
        ? "Server route"
        : node.kind === "HTTP_CLIENT_REFERENCE"
          ? "Client request"
          : node.kind === "CONFIGURATION_REFERENCE"
            ? "Configuration reference"
            : node.properties.label;
    const parent = parents.get(node.id);
    add({
      id: node.id,
      kind: node.kind,
      label,
      parent:
        parent && detailNodes.get(parent)?.kind !== "REPOSITORY"
          ? parent
          : systemId,
      graphId: node.id,
      observation: node.kind === "PACKAGE" ? "declared" : "static",
      evidence: [...(detailEvidence.get(node.id) ?? [])],
    });
    if (node.kind === "MODULE" && node.properties.path)
      moduleIds.set(node.properties.path, node.id);
  }
  const applications = new Map<string, string>();
  const listeners = new Map<
    string,
    {
      application: string;
      evidence: string;
      module: string;
      binding: string;
      unsupported: boolean;
    }[]
  >();
  const resolveRoutes = expressRoutes(analysis.modules);
  const deploymentModules = new Set(
    policy.deployment?.bindings.map(({ module }) => module),
  );
  for (const module of analysis.modules) {
    if (signal?.aborted) break;
    const moduleId = moduleIds.get(module.path);
    const entity = moduleId ? entities.get(moduleId) : undefined;
    if (!moduleId || !entity) continue;
    for (const indicator of module.configuration) {
      if (indicator.kind !== "listen-port") continue;
      const id = observed(
        { file: module.path, ...indicator.evidence.start },
        "configuration",
      );
      if (!id) continue;
      const group =
        entity.parent && entities.get(entity.parent)?.kind === "PACKAGE"
          ? entity.parent
          : moduleId;
      const app = applications.get(group) ?? systemKey("application", group);
      if (!applications.has(group)) {
        const grouped = entities.get(group);
        if (!grouped) continue;
        add({
          id: app,
          kind: "APPLICATION",
          label: grouped.label,
          parent: systemId,
          observation: "derived",
          evidence: [id],
        });
        if (entities.has(app)) {
          applications.set(group, app);
          grouped.parent = app;
        }
      }
      const port = String(indicator.port);
      const options = listeners.get(port) ?? [];
      if (options.length < 2 && !options.some((entry) => entry.evidence === id))
        options.push({
          application: app,
          evidence: id,
          module: module.path,
          binding: indicator.binding,
          unsupported:
            !!indicator.conditional || indicator.host === "unsupported",
        });
      listeners.set(port, options);
    }
  }
  const underlyingPackage = new Map<string, string>();
  for (const node of entities.values()) {
    if (signal?.aborted) break;
    if (node.parent && !entities.has(node.parent)) node.parent = systemId;
    let cursor: SystemEntity | undefined = node;
    for (let depth = 0; cursor && depth < 5; depth++) {
      if (cursor.kind === "PACKAGE" || cursor.kind === "EXTERNAL_DEPENDENCY") {
        underlyingPackage.set(node.id, cursor.id);
        break;
      }
      cursor = cursor.parent === null ? undefined : entities.get(cursor.parent);
    }
  }
  for (const edge of graph.edges) {
    if (signal?.aborted) break;
    if (!["DEPENDS_ON", "IMPORTS", "RE_EXPORTS"].includes(edge.kind)) continue;
    connect(
      "DEPENDS_ON",
      edge.from,
      edge.to,
      edge.kind === "DEPENDS_ON" ? "declared" : "derived",
      edge.evidence,
    );
    const from = underlyingPackage.get(edge.from);
    const to = underlyingPackage.get(edge.to);
    if (from && to && (from !== edge.from || to !== edge.to))
      connect("DEPENDS_ON", from, to, "derived", edge.evidence);
    const fromApp = from && applications.get(from);
    const toApp = to && applications.get(to);
    if (fromApp && toApp)
      connect("DEPENDS_ON", fromApp, toApp, "derived", edge.evidence);
  }
  if (graph.status === "completed")
    for (const module of analysis.modules) {
      if (signal?.aborted) break;
      if (deploymentModules.has(module.path)) continue;
      const from = moduleIds.get(module.path);
      if (!from) continue;
      for (const request of module.clients) {
        const origin =
          /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?$/u.exec(
            request.origin ?? "",
          );
        if (!origin || !request.method) continue;
        const options = listeners.get(origin[1] ?? "80");
        if (options?.length !== 1) continue;
        const receiver = options[0];
        if (
          !receiver ||
          receiver.unsupported ||
          deploymentModules.has(receiver.module)
        )
          continue;
        const clientEvidence = observed(
          { file: module.path, ...request.evidence.start },
          "client",
        );
        const matching = resolveRoutes(
          receiver.module,
          receiver.binding,
        ).routes.filter(
          (route) =>
            route.method === request.method &&
            matchesPath(route.path, request.path),
        );
        const chain = matching.length === 1 ? matching[0]?.evidence : undefined;
        const registration = chain?.at(-1);
        const serverEvidence =
          registration &&
          observed(
            { file: registration.file, ...registration.start },
            "server",
          );
        if (!clientEvidence || !serverEvidence) continue;
        const pack = underlyingPackage.get(from);
        connect(
          "COMMUNICATES_WITH",
          (pack && applications.get(pack)) ?? from,
          receiver.application,
          "potential",
          [
            clientEvidence,
            receiver.evidence,
            serverEvidence,
            ...(chain?.slice(0, -1) ?? []).map((e) =>
              source({ file: e.file, ...e.start }),
            ),
          ],
        );
      }
    }
  const stageByFile = new Map<string, string>();
  for (const { file, stages } of infrastructure.dockerfiles) {
    if (signal?.aborted) break;
    const build = systemKey("dockerfile", file);
    add({
      id: build,
      kind: "DEPLOYMENT",
      label: file,
      parent: systemId,
      observation: "declared",
      evidence: [],
    });
    stageByFile.set(file, build);
    const aliases = new Map<string, string>();
    for (const [index, stage] of stages.entries()) {
      const id = systemKey("stage", file, stage.name ?? String(index));
      const position = source(stage.position);
      add({
        id,
        kind: "CONTAINER_STAGE",
        label: stage.name ?? `Stage ${index + 1}`,
        parent: build,
        observation: "declared",
        evidence: [position],
      });
      const base = stage.image && aliases.get(stage.image);
      if (base) connect("BUILDS_FROM", id, base, "declared", [position]);
      for (const entry of stage.copies) {
        const from = entry.from && aliases.get(entry.from);
        if (from)
          connect("BUILDS_FROM", id, from, "declared", [
            source(entry.position),
          ]);
      }
      aliases.set(String(index), id);
      if (stage.name) aliases.set(stage.name, id);
    }
  }
  for (const deployment of infrastructure.deployments) {
    if (signal?.aborted) break;
    const container = systemKey("compose", deployment.file);
    add({
      id: container,
      kind: "DEPLOYMENT",
      label: deployment.file,
      parent: systemId,
      observation: "declared",
      evidence: [],
    });
    for (const service of deployment.services)
      add({
        id: systemKey("service", deployment.file, service.name),
        kind: "SERVICE",
        label: service.name,
        parent: container,
        observation: "declared",
        evidence: [source(service.position)],
      });
    for (const service of deployment.services) {
      const id = systemKey("service", deployment.file, service.name);
      const build =
        service.build?.dockerfile && stageByFile.get(service.build.dockerfile);
      if (build)
        connect("BUILDS_FROM", id, build, "declared", [
          source(service.position),
        ]);
      for (const dependency of service.dependsOn)
        connect(
          "DEPENDS_ON",
          id,
          systemKey("service", deployment.file, dependency.name),
          "declared",
          [source(dependency.position)],
        );
      for (const port of service.ports) source(port.position);
    }
  }
  for (const entity of entities.values()) {
    if (entity.parent && !entities.has(entity.parent)) entity.parent = systemId;
    if (entity.parent)
      connect("CONTAINS", entity.parent, entity.id, "derived", []);
  }
  const policyEvidence = () =>
    source({ file: "stacksentry.config.json", line: 1, column: 1 });
  const selected =
    policy.deployment && !signal?.aborted
      ? deploymentModel(
          policy.deployment,
          infrastructure,
          analysis.modules,
          moduleIds,
          (id) => entities.has(id),
          source,
          observed,
          graph.status === "completed",
        )
      : undefined;
  if (selected && policy.deployment) {
    selected.deployment.evidence =
      selected.deployment.evidence.filter(isEvidence);
    if (selected.deployment.status !== "standalone")
      warnings.add("DEPLOYMENT_CONTEXT_INCOMPLETE");
    for (const binding of policy.deployment.bindings)
      if (
        !selected.deployment.services.some(
          (service) =>
            service.name === binding.service &&
            service.association === "explicit",
        )
      )
        warnings.add("DEPLOYMENT_ASSOCIATION_UNRESOLVED");
    for (const service of selected.deployment.services) {
      service.evidence = service.evidence.filter(isEvidence);
      if (service.module)
        connect(
          "HOSTS",
          service.id,
          service.module,
          service.association === "explicit" ? "declared" : "potential",
          service.evidence,
        );
    }
    for (const connection of selected.connections)
      connect(
        "COMMUNICATES_WITH",
        connection.from,
        connection.to,
        "declared",
        connection.evidence,
      );
  }
  const extra = advanced(
    analysis,
    graph,
    infrastructure,
    moduleIds,
    entities,
    relationships,
    policy,
    source,
    add,
    connect,
    signal,
  );
  const findings = signal?.aborted
    ? []
    : [
        ...(graph.status === "completed"
          ? [
              ...composeFindings(infrastructure, source),
              ...environmentFindings(
                policy,
                analysis.modules,
                moduleIds,
                (position) => observed(position, "configuration"),
                policyEvidence,
              ),
            ]
          : []),
        ...extra.findings,
        ...policyFindings(policy, relationships, entities, policyEvidence),
        ...(selected?.findings ?? []),
      ]
        .filter(
          (item) =>
            item.entities.every((id) => entities.has(id)) &&
            item.evidence.length &&
            item.evidence.every(isEvidence),
        )
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (findings.length > 256) warnings.add("SYSTEM_FINDING_LIMIT");
  return {
    schemaVersion: 1,
    status: signal?.aborted
      ? "cancelled"
      : graph.status === "completed" && !warnings.size
        ? "completed"
        : "partial",
    advanced: extra.projection,
    entities: [...entities.values()],
    relationships: [...relationships.values()],
    findings: findings.slice(0, 256),
    sources: [...sources.values()],
    infrastructure,
    ...(selected ? { deployment: selected.deployment } : {}),
    warnings: [...warnings].sort(),
    durationMs: performance.now() - started,
  };
}
