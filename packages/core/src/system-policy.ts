import type { Capture } from "./safe-reader.js";
import { readRepositoryText } from "./safe-reader.js";
import { isSensitiveName } from "@stacksentry/discovery";

export interface ArchitecturePolicy {
  rules?: GovernanceRule[];
  invalid: boolean;
  forbidden: { from: string; to: string }[];
  environmentContracts: { module: string; variables: string[] }[];
  deployment?: DeploymentPolicy;
}

export interface DeploymentPolicy {
  file: string;
  bindings: { service: string; module: string; closedRoutes?: true }[];
  communications: {
    from: string;
    to: string;
    module: string;
    context: "container" | "browser";
    method: string;
    path: string;
  }[];
}

const packageName = /^(?:@[a-z\d][a-z\d._-]*\/)?[a-z\d][a-z\d._-]*$/iu;
const safeService = /^[a-z\d][a-z\d_.-]{0,79}$/iu;
const composeName = /^(?:docker-)?compose(?:\.[\w-]+)?\.ya?ml$/iu;

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function repositoryPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 512 &&
    value
      .split("/")
      .every(
        (part) =>
          /^[A-Za-z0-9_][A-Za-z0-9._-]*$/u.test(part) &&
          !part.endsWith(".") &&
          !isSensitiveName(part),
      )
  );
}

function deploymentPolicy(value: unknown): DeploymentPolicy | undefined {
  const entry = object(value);
  if (
    !entry ||
    Object.keys(entry).some(
      (key) => !["file", "bindings", "communications"].includes(key),
    ) ||
    !repositoryPath(entry.file) ||
    !composeName.test(entry.file.split("/").at(-1) ?? "") ||
    !Array.isArray(entry.bindings) ||
    entry.bindings.length > 64
  )
    return;
  const bindings: DeploymentPolicy["bindings"] = [];
  for (const item of entry.bindings as unknown[]) {
    const binding = object(item);
    if (
      !binding ||
      Object.keys(binding).some(
        (key) => !["service", "module", "closedRoutes"].includes(key),
      ) ||
      typeof binding.service !== "string" ||
      !safeService.test(binding.service) ||
      (Object.hasOwn(binding, "closedRoutes") &&
        binding.closedRoutes !== true) ||
      !repositoryPath(binding.module) ||
      !/\.[cm]?[jt]sx?$/iu.test(binding.module)
    )
      return;
    const { service, module } = binding;
    if (
      bindings.some(
        (previous) =>
          previous.service === service && previous.module === module,
      )
    )
      return;
    bindings.push({
      service,
      module,
      ...(binding.closedRoutes === true ? { closedRoutes: true } : {}),
    });
  }
  const communications: DeploymentPolicy["communications"] = [];
  if (Object.hasOwn(entry, "communications")) {
    if (
      !Array.isArray(entry.communications) ||
      entry.communications.length > 64
    )
      return;
    for (const item of entry.communications as unknown[]) {
      const rule = object(item);
      if (
        !rule ||
        Object.keys(rule).length !== 6 ||
        typeof rule.from !== "string" ||
        !safeService.test(rule.from) ||
        typeof rule.to !== "string" ||
        !safeService.test(rule.to) ||
        rule.from === rule.to ||
        !repositoryPath(rule.module) ||
        (rule.context !== "container" && rule.context !== "browser") ||
        typeof rule.method !== "string" ||
        !/^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/u.test(rule.method) ||
        typeof rule.path !== "string" ||
        !/^\/(?!\/)[\w./~-]{0,240}$/u.test(rule.path)
      )
        return;
      const { from, to, module, context, method, path } = rule;
      if (
        communications.some(
          (previous) =>
            previous.module === module &&
            previous.method === method &&
            previous.path === path,
        )
      )
        return;
      communications.push({ from, to, module, context, method, path });
    }
  }
  return { file: entry.file, bindings, communications };
}

export async function readArchitecturePolicy(
  root: string,
  paths: readonly string[],
  signal?: AbortSignal,
  capture?: Capture,
): Promise<ArchitecturePolicy> {
  const file = "stacksentry.config.json";
  const disabled = { invalid: false, forbidden: [], environmentContracts: [] };
  const invalid = { ...disabled, invalid: true };
  if (!paths.includes(file)) return disabled;
  const source = await readRepositoryText(
    root,
    file,
    16 * 1024,
    signal,
    capture,
  );
  if (source.status !== "ok") return invalid;
  try {
    const parsed = object(JSON.parse(source.text) as unknown);
    if (parsed?.enabled === false) return disabled;
    if (
      parsed?.enabled !== true ||
      Object.keys(parsed).some(
        (key) =>
          ![
            "enabled",
            "forbiddenPackageDependencies",
            "environmentContracts",
            "governance",
            "deployment",
          ].includes(key),
      )
    )
      return invalid;
    const pairs: unknown = Object.hasOwn(parsed, "forbiddenPackageDependencies")
      ? parsed.forbiddenPackageDependencies
      : [];
    const contracts: unknown = Object.hasOwn(parsed, "environmentContracts")
      ? parsed.environmentContracts
      : [];
    if (
      !Array.isArray(pairs) ||
      pairs.length > 32 ||
      !Array.isArray(contracts) ||
      contracts.length > 32
    )
      return invalid;
    const forbidden: ArchitecturePolicy["forbidden"] = [];
    for (const item of pairs as unknown[]) {
      const entry = object(item);
      if (
        !entry ||
        Object.keys(entry).length !== 2 ||
        typeof entry.from !== "string" ||
        typeof entry.to !== "string" ||
        [entry.from, entry.to].some(
          (name) => name.length > 214 || !packageName.test(name),
        )
      )
        return invalid;
      if (
        !forbidden.some(
          ({ from, to }) => from === entry.from && to === entry.to,
        )
      )
        forbidden.push({ from: entry.from, to: entry.to });
    }
    const environmentContracts: ArchitecturePolicy["environmentContracts"] = [];
    for (const item of contracts as unknown[]) {
      const entry = object(item);
      if (
        !entry ||
        Object.keys(entry).length !== 2 ||
        !repositoryPath(entry.module) ||
        environmentContracts.some(({ module }) => module === entry.module) ||
        !Array.isArray(entry.variables) ||
        entry.variables.length > 64
      )
        return invalid;
      const variables: string[] = [];
      for (const value of entry.variables as unknown[]) {
        if (
          typeof value !== "string" ||
          !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/u.test(value) ||
          variables.includes(value)
        )
          return invalid;
        variables.push(value);
      }
      environmentContracts.push({ module: entry.module, variables });
    }
    const rules =
      parsed.governance === undefined ? [] : governance(parsed.governance);
    if (!rules) return invalid;
    const deployment = Object.hasOwn(parsed, "deployment")
      ? deploymentPolicy(parsed.deployment)
      : undefined;
    if (Object.hasOwn(parsed, "deployment") && !deployment) return invalid;
    return {
      ...(rules.length ? { rules } : {}),
      invalid: false,
      forbidden,
      environmentContracts,
      ...(deployment ? { deployment } : {}),
    };
  } catch {
    return invalid;
  }
}

const kinds = [
  "forbid-package",
  "allow-package-only",
  "forbid-layer",
  "forbid-service",
  "forbid-cycle",
  "require-endpoint",
  "require-variable",
] as const;
export interface GovernanceRule {
  kind: (typeof kinds)[number];
  scope: string;
  target: string;
  severity: "warning" | "info" | "error";
  rationale: string;
  suppress?: { reason: string; until?: string };
}
function explanation(v: unknown): v is string {
  return typeof v === "string" && /^[\w .,-]{1,160}$/u.test(v) && !!v.trim();
}
export function governance(input: unknown): GovernanceRule[] | undefined {
  const doc = object(input);
  if (
    !doc ||
    doc.version !== 1 ||
    Object.keys(doc).length !== 2 ||
    !Array.isArray(doc.rules) ||
    doc.rules.length > 64
  )
    return;
  const rules: GovernanceRule[] = [];
  for (const value of doc.rules as unknown[]) {
    const r = object(value);
    if (
      !r ||
      Object.keys(r).some(
        (k) =>
          ![
            "kind",
            "scope",
            "target",
            "severity",
            "rationale",
            "suppress",
          ].includes(k),
      )
    )
      return;
    const kind = kinds.find((k) => k === r.kind);
    const { scope, target, severity, rationale } = r;
    if (
      !kind ||
      typeof scope !== "string" ||
      typeof target !== "string" ||
      scope.length > 512 ||
      target.length > 512 ||
      !explanation(rationale) ||
      (severity !== "warning" && severity !== "error" && severity !== "info")
    )
      return;
    if (
      kind.includes("package")
        ? !packageName.test(scope) || !packageName.test(target)
        : kind === "forbid-service"
          ? !safeService.test(scope) || !safeService.test(target)
          : !repositoryPath(scope)
    )
      return;
    if (
      (kind === "forbid-layer" && !repositoryPath(target)) ||
      (kind === "forbid-cycle" && target !== "self") ||
      (kind === "require-variable" &&
        !/^[A-Z_][A-Z0-9_]{0,127}$/u.test(target)) ||
      (kind === "require-endpoint" &&
        !/^(GET|POST|PATCH|PUT|DELETE|OPTIONS|HEAD) \/[\w:/.-]*$/u.test(target))
    )
      return;
    if (
      rules.some(
        (previous) =>
          previous.kind === kind &&
          previous.scope === scope &&
          (kind === "allow-package-only" || previous.target === target),
      )
    )
      return;
    const rule: GovernanceRule = { kind, scope, target, severity, rationale };
    if (r.suppress !== undefined) {
      const s = object(r.suppress);
      if (
        !s ||
        !explanation(s.reason) ||
        Object.keys(s).some((k) => k !== "reason" && k !== "until")
      )
        return;
      const until = s.until;
      if (
        until !== undefined &&
        (typeof until !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/u.test(until) ||
          !Number.isFinite(Date.parse(until)) ||
          new Date(until).toISOString().slice(0, 10) !== until)
      )
        return;
      rule.suppress = { reason: s.reason, ...(until ? { until } : {}) };
    }
    rules.push(rule);
  }
  return rules;
}
