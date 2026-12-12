import { posix } from "node:path";
import type { SourceModule } from "@stacksentry/static-analysis";
import type {
  Infrastructure,
  Position,
  PublishedPort,
} from "./infrastructure.js";
import type { ArchitecturePolicy } from "./system-policy.js";
import { systemKey } from "./system-types.js";
import type {
  SystemEntity,
  SystemFinding,
  SystemRelationship,
} from "./system-types.js";

export function finding(
  ruleId: string,
  title: string,
  investigation: string,
  entities: string[],
  evidence: string[],
  advisory = false,
): SystemFinding {
  return {
    id: systemKey(ruleId, ...entities, ...evidence),
    ruleId,
    ruleVersion: 1,
    severity: "warning",
    certainty: advisory ? "advisory" : "supported",
    title,
    investigation,
    entities,
    evidence,
  };
}

function interfacesOverlap(left: PublishedPort, right: PublishedPort): boolean {
  if (left.host === undefined || right.host === undefined)
    return left.host === right.host;
  return (
    left.host === right.host ||
    left.host === "0.0.0.0" ||
    right.host === "0.0.0.0"
  );
}

export function composeFindings(
  infrastructure: Infrastructure,
  source: (position: Position) => string,
): SystemFinding[] {
  const result: SystemFinding[] = [];
  // An ignored or unreadable sibling document could change a deployment.
  if (infrastructure.warnings.length) return result;
  for (const deployment of infrastructure.deployments) {
    if (
      !deployment.complete ||
      !/^(?:docker-)?compose\.ya?ml$/iu.test(posix.basename(deployment.file)) ||
      infrastructure.deployments.some(
        (other) =>
          other !== deployment &&
          posix.dirname(other.file) === posix.dirname(deployment.file),
      )
    )
      continue;
    const services = new Set(deployment.services.map(({ name }) => name));
    const bindings = new Map<
      string,
      { service: string; binding: PublishedPort }[]
    >();
    const serviceId = (name: string) =>
      systemKey("service", deployment.file, name);
    for (const service of deployment.services) {
      if (result.length >= 257) return result;
      for (const dependency of service.dependsOn) {
        if (dependency.optional || services.has(dependency.name)) continue;
        result.push(
          finding(
            "compose-undefined-service",
            "Declared service dependency is undefined",
            "Check the dependency name against services in this Compose file. Review any overlays used by the deployment.",
            [serviceId(service.name)],
            [source(dependency.position)],
          ),
        );
        if (result.length >= 257) return result;
      }
      if (service.profiles.length || service.isolationUnknown) continue;
      for (const binding of service.ports) {
        if (!binding.published) continue;
        const key = systemKey(String(binding.published), binding.protocol);
        const candidates = bindings.get(key) ?? [];
        for (const other of candidates) {
          if (
            other.service === service.name ||
            !interfacesOverlap(binding, other.binding)
          )
            continue;
          result.push(
            finding(
              "compose-published-port-overlap",
              "Declared published host port bindings overlap",
              "Check whether these services run together and compare their host bindings. Compose target ports are separate from published ports.",
              [serviceId(other.service), serviceId(service.name)],
              [source(other.binding.position), source(binding.position)],
              true,
            ),
          );
          if (result.length >= 257) return result;
        }
        candidates.push({ service: service.name, binding });
        bindings.set(key, candidates);
      }
    }
  }
  return result;
}

export function policyFindings(
  policy: ArchitecturePolicy,
  edges: ReadonlyMap<string, SystemRelationship>,
  entities: ReadonlyMap<string, SystemEntity>,
  policyEvidence: () => string,
): SystemFinding[] {
  if (!policy.forbidden.length) return [];
  const packages = new Map<string, string | null>();
  for (const item of entities.values())
    if (item.kind === "PACKAGE")
      packages.set(item.label, packages.has(item.label) ? null : item.id);
  return policy.forbidden.flatMap(({ from, to }) => {
    const a = packages.get(from);
    const b = packages.get(to);
    if (!a || !b) return [];
    const edge = edges.get(systemKey("DEPENDS_ON", a, b));
    return edge?.evidence.length
      ? [
          finding(
            "policy-forbidden-package-dependency",
            "Dependency violates a configured package policy",
            "Review the package dependency and the explicitly enabled policy in stacksentry.config.json.",
            [a, b],
            [...edge.evidence, policyEvidence()],
          ),
        ]
      : [];
  });
}

export function environmentFindings(
  policy: ArchitecturePolicy,
  modules: readonly SourceModule[],
  moduleIds: ReadonlyMap<string, string>,
  observed: (position: Position) => string | undefined,
  policyEvidence: () => string,
): SystemFinding[] {
  if (!policy.environmentContracts.length) return [];
  const byPath = new Map(modules.map((module) => [module.path, module]));
  const result: SystemFinding[] = [];
  for (const contract of policy.environmentContracts) {
    const module = byPath.get(contract.module);
    const entity = moduleIds.get(contract.module);
    if (!module || !entity) continue;
    const covered = new Set(contract.variables);
    for (const item of module.configuration) {
      if (item.kind !== "environment" || covered.has(item.name)) continue;
      const reference = observed({ file: module.path, ...item.evidence.start });
      if (!reference) continue;
      covered.add(item.name);
      result.push(
        finding(
          "configuration-contract-missing-variable",
          "Environment reference is missing from the configured module contract",
          "Review the cited static reference and update the module contract if the variable belongs to it.",
          [entity],
          [reference, policyEvidence()],
        ),
      );
      if (result.length >= 257) return result;
    }
  }
  return result;
}
