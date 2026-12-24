import { expressRoutes, matchesPath } from "@stacksentry/static-analysis";
import type { SourceModule } from "@stacksentry/static-analysis";
import type {
  ComposeService,
  Infrastructure,
  Position,
} from "./infrastructure.js";
import type { DeploymentPolicy } from "./system-policy.js";
import { finding } from "./system-rules.js";
import { systemKey } from "./system-types.js";
import type { SystemDeployment, SystemFinding } from "./system-types.js";

type Service = SystemDeployment["services"][number];
type Observe = (position: Position, category: string) => string | undefined;

function supportedService(service: ComposeService): boolean {
  return (
    service.networkMode === "bridge" &&
    !service.isolationUnknown &&
    !service.startupOverride
  );
}

function sharesNetwork(left: Service, right: Service): boolean {
  return left.networks.some((network) => right.networks.includes(network));
}

function requestOrigin(
  origin: string | null,
): { host: string; port: number } | undefined {
  const match = /^http:\/\/([a-z\d-]+|127\.0\.0\.1)(?::(\d{1,5}))?$/u.exec(
    origin ?? "",
  );
  if (match?.[1]) return { host: match[1], port: Number(match[2] ?? 80) };
  return undefined;
}

export function deploymentModel(
  policy: DeploymentPolicy,
  infrastructure: Infrastructure,
  modules: readonly SourceModule[],
  moduleIds: ReadonlyMap<string, string>,
  retained: (id: string) => boolean,
  source: (position: Position) => string,
  observed: Observe,
  complete: boolean,
) {
  const resolveRoutes = expressRoutes(modules);
  const config = source({
    file: "stacksentry.config.json",
    line: 1,
    column: 1,
  });
  const selected = infrastructure.deployments.find(
    ({ file }) => file === policy.file,
  );
  const status = !selected
    ? "unavailable"
    : selected.complete &&
        complete &&
        !infrastructure.warnings.some(({ code }) => code === "INFRA_FILE_LIMIT")
      ? "standalone"
      : "incomplete";
  const deployment: SystemDeployment = {
    file: policy.file,
    status,
    evidence: [config],
    services: [],
  };
  const findings: SystemFinding[] = [];
  const connections: { from: string; to: string; evidence: string[] }[] = [];
  if (!selected) return { deployment, findings, connections };
  const byPath = new Map(modules.map((module) => [module.path, module]));
  const candidates = new Map(
    selected.services.map((service) => [service.name, service]),
  );
  const bindings = new Map<
    string,
    { module: SourceModule; entity: Service; listener: number; proof: string[] }
  >();

  for (const service of selected.services) {
    const id = systemKey("service", selected.file, service.name);
    if (!retained(id)) continue;
    const declared = policy.bindings.filter(
      (entry) => entry.service === service.name,
    );
    const context = service.build?.context;
    const dockerfile =
      context && context !== "." && supportedService(service)
        ? infrastructure.dockerfiles.find(
            ({ file }) => service.build?.dockerfile === file,
          )
        : undefined;
    const potential = [];
    if (!declared.length && dockerfile && context && status === "standalone")
      for (const candidate of modules) {
        if (
          candidate.path.startsWith(context + "/") &&
          candidate.configuration.some(({ kind }) => kind === "listen-port")
        ) {
          potential.push(candidate.path);
          if (potential.length === 2) break;
        }
      }
    const path =
      declared.length === 1
        ? declared[0]?.module
        : potential.length === 1
          ? potential[0]
          : undefined;
    const module = path ? byPath.get(path) : undefined;
    const moduleId = path ? moduleIds.get(path) : undefined;
    const evidence = [config, source(service.position)];
    const resolved =
      module && !module.declarationFile && moduleId && retained(moduleId);
    if (resolved)
      evidence.push(source({ file: module.path, line: 1, column: 1 }));
    const stage = dockerfile?.stages[0];
    if (potential.length && stage) evidence.push(source(stage.position));
    const entity: Service = {
      id,
      name: service.name,
      networkMode: service.networkMode ?? "unknown",
      networks:
        service.networkMode === "bridge"
          ? service.networks.length
            ? service.networks
            : ["default"]
          : [],
      association:
        declared.length > 1 || potential.length > 1
          ? "ambiguous"
          : resolved
            ? declared.length
              ? "explicit"
              : "potential"
            : "unresolved",
      ...(resolved ? { module: moduleId } : {}),
      evidence,
    };
    deployment.services.push(entity);
    if (
      status !== "standalone" ||
      !resolved ||
      entity.association !== "explicit" ||
      !supportedService(service)
    )
      continue;
    const listeners = module.configuration.filter(
      (entry) =>
        entry.kind === "listen-port" || entry.kind === "listen-unresolved",
    );
    const listener = listeners[0];
    if (
      listeners.length !== 1 ||
      listener?.kind !== "listen-port" ||
      listener.conditional ||
      listener.host === "loopback" ||
      listener.host === "unsupported" ||
      module.server.filter(({ kind }) => kind === "application").length !== 1
    )
      continue;
    const observation = observed(
      { file: module.path, ...listener.evidence.start },
      "configuration",
    );
    if (!observation) continue;
    const proof = [...evidence, observation];
    if (listener.constant)
      proof.push(source({ file: module.path, ...listener.constant.start }));
    bindings.set(service.name, {
      module,
      entity,
      listener: listener.port,
      proof,
    });
    const [port] = service.ports;
    if (
      service.ports.length === 1 &&
      port?.protocol === "tcp" &&
      port.target !== listener.port
    ) {
      findings.push({
        ...finding(
          "compose-application-target-port-mismatch",
          "Compose target port differs from the bound application listener",
          "Compare the declared container target port with the cited application listener. Confirm the actual container entry point and check for forwarding or runtime overrides.",
          [id, moduleId],
          [...proof, source(port.position)],
          true,
        ),
        portFacts: {
          ...(port.published ? { publishedHost: port.published } : {}),
          containerTarget: port.target,
          applicationListener: listener.port,
        },
      });
    }
  }

  for (const contract of policy.communications) {
    const from = deployment.services.find(({ name }) => name === contract.from);
    const fromService = candidates.get(contract.from);
    const to = bindings.get(contract.to);
    const target = candidates.get(contract.to);
    if (
      !from?.module ||
      from.association !== "explicit" ||
      !fromService ||
      !to?.entity.module ||
      !target ||
      !supportedService(fromService) ||
      moduleIds.get(contract.module) !== from.module
    )
      continue;
    const client = byPath.get(contract.module);
    const occurrences = client?.clients.filter(
      ({ method, path }) =>
        method === contract.method && path === contract.path,
    );
    const request = occurrences?.[0];
    if (!request || occurrences?.length !== 1) continue;
    const origin = requestOrigin(request.origin);
    const reference = observed(
      { file: contract.module, ...request.evidence.start },
      "client",
    );
    if (!origin || !reference) continue;
    const evidence = [...new Set([...from.evidence, ...to.proof, reference])];
    const entities = [from.id, to.entity.id, from.module, to.entity.module];
    connections.push({
      from: from.id,
      to: to.entity.id,
      evidence: [...evidence],
    });
    const advisory = (
      id: string,
      title: string,
      next: string,
      proof = evidence,
    ) =>
      findings.push({
        ...finding(id, title, next, entities, proof, true),
        clientScope:
          contract.context === "container"
            ? "internal-service-hostname"
            : "external-client-origin",
      });
    if (contract.context === "container") {
      if (!sharesNetwork(from, to.entity)) continue;
      if (origin.host === "localhost" || origin.host === "127.0.0.1") {
        advisory(
          "deployment-origin-mismatch",
          "Container client uses a loopback origin for another service",
          "Confirm client process placement and the intended container origin. Loopback addresses refer to the client container.",
        );
        continue;
      }
      const names = new Set<string>();
      for (const candidate of deployment.services) {
        if (!sharesNetwork(from, candidate)) continue;
        const aliases = candidates.get(candidate.name)?.networkAliases ?? [];
        const matches =
          candidate.name.toLowerCase() === origin.host ||
          aliases.some(
            ({ network, alias }) =>
              from.networks.includes(network) &&
              alias.toLowerCase() === origin.host,
          );
        if (matches) names.add(candidate.name);
      }
      if (names.size === 0) {
        if (
          deployment.services.some(
            ({ networkMode }) => networkMode === "unknown",
          )
        )
          continue;
        advisory(
          "deployment-service-hostname-mismatch",
          "Declared internal client hostname is absent from its shared networks",
          "Check the explicit internal contract, Compose service names, and network aliases. Verify DNS from the running client separately.",
        );
        continue;
      }
      if (names.size !== 1 || !names.has(contract.to)) continue;
      if (origin.port !== to.listener) {
        advisory(
          "deployment-origin-mismatch",
          "Container client uses a different port from the bound listener",
          "Compare the container-network destination with the bound listener. Published host ports have a separate scope.",
        );
        continue;
      }
    } else {
      if (origin.host !== "localhost" && origin.host !== "127.0.0.1") continue;
      const [mapping] = target.ports;
      if (
        target.ports.length !== 1 ||
        !mapping?.published ||
        mapping.protocol !== "tcp" ||
        mapping.target !== to.listener ||
        (mapping.host &&
          mapping.host !== "0.0.0.0" &&
          mapping.host !== "127.0.0.1")
      )
        continue;
      evidence.push(source(mapping.position));
      if (origin.port !== mapping.published) {
        advisory(
          "deployment-origin-mismatch",
          "Browser client origin differs from the declared published host port",
          "Check the configured direct loopback browser origin and Compose host binding. Other proxies or browser hosts can use different origins.",
        );
        continue;
      }
    }
    if (
      !policy.bindings.some(
        ({ service, closedRoutes }) => service === contract.to && closedRoutes,
      )
    )
      continue;
    const app = to.module.server.find((s) => s.kind === "application");
    if (!app || contract.method === "HEAD" || contract.method === "OPTIONS")
      continue;
    const { complete: covered, routes } = resolveRoutes(
      to.module.path,
      app.binding,
    );
    if (!covered || !routes.length) continue;
    const atPath = routes.filter((r) => matchesPath(r.path, contract.path));
    if (atPath.some((r) => r.method === contract.method)) continue;
    const comparable = atPath[0] ?? routes[0];
    const registration = comparable?.evidence.at(-1);
    const route =
      registration &&
      observed({ file: registration.file, ...registration.start }, "server");
    if (route)
      advisory(
        "deployment-api-contract-mismatch",
        atPath.length
          ? "Bound application declares a different HTTP method at the client path"
          : "Client path is absent from the bound module's supported route declarations",
        "Review the cited client and the bound module's supported route declarations. Routes registered elsewhere or added at runtime may change the effective API.",
        [
          ...evidence,
          ...(comparable?.evidence.slice(0, -1) ?? []).map((e) =>
            source({ file: e.file, ...e.start }),
          ),
          route,
        ],
      );
  }
  return { deployment, findings, connections };
}
