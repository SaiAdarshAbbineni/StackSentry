import { posix } from "node:path";
import {
  dependencyCycles,
  graphId,
  sourceEvidenceId,
} from "@stacksentry/graph";
import type {
  ServerIndicator,
  SourceEvidence,
} from "@stacksentry/static-analysis";
import type {
  DiagnosticInput,
  DiagnosticRule,
  FindingDetails,
} from "./types.js";

export class RuleLimit extends Error {}

function workspaceScopes(input: DiagnosticInput): Set<string> {
  const exact = new Set<string>();
  const wildcard = new Set<string>();
  for (const workspace of input.workspaces) {
    const scope = posix.dirname(workspace.manifest);
    const patterns = workspace.patterns.map((pattern) =>
      pattern.replace(/^\.\//u, "").replace(/\/$/u, ""),
    );
    if (
      !patterns.length ||
      patterns.some(
        (pattern) =>
          !/^(?:[\w.-]+\/)*[\w.-]+(?:\/\*)?$/u.test(pattern) ||
          pattern
            .split("/")
            .some((segment) => segment === "." || segment === ".."),
      )
    )
      continue;
    exact.add(scope);
    for (const pattern of patterns) {
      if (pattern.endsWith("/*"))
        wildcard.add(posix.join(scope, pattern.slice(0, -2)));
      else exact.add(posix.join(scope, pattern));
    }
  }
  return new Set(
    input.packages
      .filter(
        ({ scope }) => exact.has(scope) || wildcard.has(posix.dirname(scope)),
      )
      .map(({ scope }) => scope),
  );
}

function* cycles(
  input: DiagnosticInput,
  kind: "MODULE" | "PACKAGE",
): Iterable<FindingDetails> {
  const members = kind === "PACKAGE" ? workspaceScopes(input) : undefined;
  const eligible = new Set(
    input.graph
      .serialize()
      .nodes.filter(
        (node) =>
          node.kind === kind &&
          (!members ||
            (node.properties.scope !== undefined &&
              members.has(node.properties.scope))),
      )
      .map(({ id }) => id),
  );
  const options = {
    eligible,
    ...(input.signal ? { signal: input.signal } : {}),
  };
  const all = dependencyCycles(input.graph, options);
  const runtime =
    kind === "MODULE"
      ? dependencyCycles(input.graph, { ...options, includeTypeOnly: false })
      : all;
  if (all.truncated || runtime.truncated) throw new RuleLimit();
  const live = new Set(runtime.components.flat());
  for (const entities of all.components) {
    if (input.signal?.aborted) return;
    const ids = new Set(entities);
    const edges = entities.flatMap((id) =>
      input.graph.directDependencies(id).filter((edge) => ids.has(edge.to)),
    );
    const typeOnly = edges.some((edge) => edge.typeOnly);
    yield {
      title:
        kind === "PACKAGE"
          ? "Declared workspace package cycle"
          : "Circular module dependencies",
      description:
        kind === "PACKAGE"
          ? "Workspace dependency declarations form a cycle."
          : entities.some((id) => live.has(id))
            ? `Static module references form a cycle after removing type-only edges.${typeOnly ? " The component also contains type-only relationships." : ""}`
            : "The observed cycle depends on type-only relationships.",
      severity: "warning",
      certainty: "supported",
      entities,
      evidence: edges.flatMap(({ evidence }) => evidence),
      recommendation:
        "Inspect the dependencies and consider moving shared contracts to an independent module.",
      limitations: [
        kind === "PACKAGE"
          ? "Based on package declarations."
          : "Static cycles do not establish runtime failure.",
      ],
    };
  }
}

function* unresolved(input: DiagnosticInput): Iterable<FindingDetails> {
  if (input.analysis.status !== "completed") return;
  for (const module of input.analysis.modules) {
    if (input.signal?.aborted) return;
    for (const reference of module.imports) {
      if (reference.resolution.status !== "UNRESOLVED") continue;
      yield {
        title: "Unresolved local import",
        description:
          "The observed relative reference has no matching path under the supported resolution rules.",
        severity: "warning",
        certainty: "supported",
        entities: [graphId("MODULE", module.path)],
        evidence: [sourceEvidenceId(reference.evidence)],
        recommendation:
          "Check the path, extension, and discovery and build configuration.",
        limitations: [
          "Resolution uses the discovered inventory and limited module semantics.",
        ],
      };
    }
  }
}

function* undeclared(input: DiagnosticInput): Iterable<FindingDetails> {
  if (input.analysis.status !== "completed") return;
  const members = workspaceScopes(input);
  const packages = new Map(input.packages.map((pkg) => [pkg.scope, pkg]));
  for (const module of input.analysis.modules) {
    if (input.signal?.aborted) return;
    let scope = posix.dirname(module.path);
    while (scope !== "." && !packages.has(scope)) scope = posix.dirname(scope);
    const source = packages.get(scope);
    if (!source || !members.has(scope)) continue;
    for (const reference of module.imports) {
      const r = reference.resolution;
      if (
        r.status !== "RESOLVED" ||
        r.method !== "workspace-package" ||
        !members.has(r.scope) ||
        scope === r.scope
      )
        continue;
      const target = packages.get(r.scope);
      if (
        !target?.name ||
        source.dependencies.includes(target.name) ||
        source.devDependencies.includes(target.name)
      )
        continue;
      yield {
        title: "Workspace relationship lacks a dependency declaration",
        description:
          "An import names another workspace member without a dependency or development dependency declaration.",
        severity: "warning",
        certainty: "advisory",
        entities: [graphId("PACKAGE", scope), graphId("PACKAGE", target.scope)],
        evidence: [sourceEvidenceId(reference.evidence)],
        recommendation:
          "Verify package membership and declare the dependency if required.",
        limitations: [
          "Peer, optional, and custom workspace configuration may affect the result.",
        ],
      };
    }
  }
}

interface Listener {
  path: string;
  binding: string;
  evidence: SourceEvidence;
}
interface Route {
  path: string;
  method: string;
  evidence: SourceEvidence[];
}
function simple(path: string): boolean {
  return (
    /^\/[\w.~/-]*$/u.test(path) &&
    !path.includes("//") &&
    !path.split("/").some((part) => part === ".." || part === ".")
  );
}

function* http(
  input: DiagnosticInput,
  mode: "endpoint" | "method",
): Iterable<FindingDetails> {
  if (input.analysis.status !== "completed") return;
  const listeners = new Map<number, Listener[]>();
  const servers = new Map<string, ServerIndicator[]>();
  for (const module of input.analysis.modules) {
    if (input.signal?.aborted) return;
    for (const indicator of module.server) {
      const id = JSON.stringify([module.path, indicator.binding]);
      const items = servers.get(id) ?? [];
      items.push(indicator);
      servers.set(id, items);
    }
    for (const reference of module.configuration) {
      if (reference.kind !== "listen-port") continue;
      const items = listeners.get(reference.port) ?? [];
      items.push({
        path: module.path,
        binding: reference.binding,
        evidence: reference.evidence,
      });
      listeners.set(reference.port, items);
    }
  }
  let budget = 100_000;
  function spend(): void {
    if (--budget < 0) throw new RuleLimit();
  }
  const cache = new Map<number, Route[]>();
  function routesFor(port: number, listener: Listener): Route[] {
    const cached = cache.get(port);
    if (cached) return cached;
    const routes: Route[] = [];
    const unknown = () => {
      cache.set(port, []);
      return [];
    };
    for (const item of servers.get(
      JSON.stringify([listener.path, listener.binding]),
    ) ?? []) {
      spend();
      if (
        item.kind === "unresolved-routing" ||
        ((item.kind === "route" || item.kind === "mount") &&
          (!item.path || !simple(item.path)))
      )
        return unknown();
      if (!item.path || !simple(item.path)) continue;
      if (item.kind === "route" && item.method)
        routes.push({
          path: item.path,
          method: item.method,
          evidence: [item.evidence],
        });
      if (item.kind === "mount" && item.router) {
        for (const route of servers.get(
          JSON.stringify([listener.path, item.router]),
        ) ?? []) {
          spend();
          if (
            route.kind === "unresolved-routing" ||
            route.kind === "mount" ||
            (route.kind === "route" && (!route.path || !simple(route.path)))
          )
            return unknown();
          if (
            route.kind === "route" &&
            route.path &&
            route.method &&
            simple(route.path)
          ) {
            routes.push({
              path: item.path.replace(/\/$/u, "") + route.path,
              method: route.method,
              evidence: [item.evidence, route.evidence],
            });
          }
        }
      }
    }
    cache.set(port, routes);
    return routes;
  }

  for (const module of input.analysis.modules) {
    for (const client of module.clients) {
      if (input.signal?.aborted) return;
      if (!client.origin || !simple(client.path)) continue;
      const match =
        /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)$/u.exec(
          client.origin,
        );
      if (!match?.[1]) continue;
      const port = Number(match[1]);
      const possible = listeners.get(port);
      const listener = possible?.[0];
      if (possible?.length !== 1 || !listener) continue;
      const routes = routesFor(port, listener);
      if (routes.length === 0) continue;
      const matching: Route[] = [];
      for (const route of routes) {
        spend();
        if (route.path === client.path) matching.push(route);
      }
      if (
        mode === "endpoint"
          ? matching.length !== 0
          : matching.length === 0 ||
            !client.method ||
            client.method === "OPTIONS" ||
            matching.some(
              ({ method }) =>
                method === client.method ||
                (client.method === "HEAD" && method === "GET"),
            )
      )
        continue;
      yield {
        title:
          mode === "method"
            ? "HTTP method mismatch indicator"
            : "API endpoint mismatch indicator",
        description:
          mode === "method"
            ? "The loopback request method is absent from observed registrations for its literal path."
            : "The loopback request path is absent from observed literal routes on the corresponding listen port.",
        severity: "info",
        certainty: "advisory",
        entities: [
          graphId("MODULE", module.path),
          graphId("MODULE", listener.path),
        ],
        evidence: [
          client.evidence,
          listener.evidence,
          ...(mode === "method" ? matching : routes)
            .slice(0, 8)
            .flatMap(({ evidence }) => evidence),
        ].map(sourceEvidenceId),
        recommendation:
          "Check effective server registrations and client routing in the intended environment.",
        limitations: [
          "Dynamic routes, other routing frameworks, and runtime topology may differ.",
        ],
      };
    }
  }
}

export const defaultRules: readonly DiagnosticRule[] = [
  {
    id: "circular-modules",
    version: 1,
    run: (input) => cycles(input, "MODULE"),
  },
  { id: "unresolved-local-import", version: 1, run: unresolved },
  { id: "undeclared-workspace-dependency", version: 1, run: undeclared },
  {
    id: "workspace-package-cycle",
    version: 1,
    run: (input) => cycles(input, "PACKAGE"),
  },
  {
    id: "api-endpoint-mismatch",
    version: 1,
    run: (input) => http(input, "endpoint"),
  },
  {
    id: "http-method-mismatch",
    version: 1,
    run: (input) => http(input, "method"),
  },
];
