import { posix } from "node:path";
import type { Infrastructure } from "./infrastructure.js";
import { ArchitectureGraph, dependencyCycles } from "@stacksentry/graph";
import type { GraphSnapshot } from "@stacksentry/graph";
import { expressRoutes } from "@stacksentry/static-analysis";
import type {
  SourceModule,
  SourceEvidence,
  ImportReference,
  StaticAnalysisResult,
} from "@stacksentry/static-analysis";
import type {
  SystemEntity,
  SystemRelationship,
  SystemFinding,
} from "./system-types.js";
import type { ArchitecturePolicy } from "./system-policy.js";
import { finding } from "./system-rules.js";
import { systemKey } from "./system-types.js";

type State =
  "RESOLVED" | "AMBIGUOUS" | "UNRESOLVED" | "EXTERNAL" | "UNSUPPORTED";
export interface Fact {
  kind:
    | "module"
    | "symbol"
    | "endpoint"
    | "database"
    | "configuration"
    | "adapter"
    | "metric"
    | "policy"
    | "client";
  file: string;
  line: number;
  column: number;
  label: string;
  target: string;
  state: State;
  reason: string;
}
export interface Advanced {
  schemaVersion: 1;
  rows: Fact[];
  partial: boolean;
}
function target(i: ImportReference) {
  const r = i.resolution;
  return r.status === "RESOLVED" && "target" in r ? r.target : undefined;
}

function symbols(index: Map<string, SourceModule>) {
  let work = 150000;
  return (start: string, name: string, typeOnly: boolean) => {
    const stack = [{ file: start, name, typeOnly }],
      visited = new Set<string>(),
      hits = new Set<string>();
    let unknown = false;
    while (stack.length) {
      const item = stack.pop();
      if (!item) break;
      const key = JSON.stringify(item);
      if (visited.has(key)) continue;
      visited.add(key);
      const m = index.get(item.file);
      if (
        !m ||
        visited.size > 2048 ||
        (work -= 1 + m.imports.length + m.exports.length) < 0
      ) {
        unknown = true;
        break;
      }
      const direct = m.exports.filter((e) => e.name === item.name);
      if (direct.length > 1) {
        unknown = true;
        break;
      }
      if (
        direct.some(
          (e) => e.kind !== "re-export" && (!e.typeOnly || item.typeOnly),
        )
      ) {
        hits.add(item.file + "#" + item.name);
        continue;
      }
      for (const r of m.imports) {
        if (r.kind !== "re-export" || (r.typeOnly && !item.typeOnly)) continue;
        if ((work -= r.bindings.length) < 0) {
          unknown = true;
          break;
        }
        const b = r.bindings.find((v) => v.local === item.name);
        if (
          !b &&
          (direct.length || r.bindings.length || item.name === "default")
        )
          continue;
        const file = target(r);
        if (!file || b?.imported === "*" || (b?.typeOnly && !item.typeOnly))
          unknown = true;
        else
          stack.push({
            file,
            name: b?.imported ?? item.name,
            typeOnly: item.typeOnly,
          });
      }
    }
    const state: State =
      hits.size > 1
        ? "AMBIGUOUS"
        : hits.size === 1 && !unknown
          ? "RESOLVED"
          : "UNSUPPORTED";
    return { state, value: state === "RESOLVED" ? ([...hits][0] ?? "") : "" };
  };
}

export function advanced(
  analysis: StaticAnalysisResult,
  graph: GraphSnapshot,
  infrastructure: Infrastructure,
  ids: Map<string, string>,
  entities: Map<string, SystemEntity>,
  relationships: Map<string, SystemRelationship>,
  policy: ArchitecturePolicy,
  source: (p: { file: string; line: number; column: number }) => string,
  add: (e: SystemEntity) => void,
  connect: (
    kind: SystemRelationship["kind"],
    from: string,
    to: string,
    certainty: SystemRelationship["certainty"],
    evidence: string[],
  ) => void,
  signal?: AbortSignal,
) {
  const rows: Fact[] = [],
    findings: SystemFinding[] = [];
  let partial = graph.status !== "completed" || analysis.status !== "completed",
    bytes = 0;
  const emit = (
    kind: Fact["kind"],
    file: string,
    label: string,
    target: string,
    reason: string,
    state: State = "RESOLVED",
    proof?: Pick<SourceEvidence, "file" | "start">,
  ) => {
    // Match the per-field bound enforced when reopening stored snapshots.
    if (
      rows.length >= 12000 ||
      bytes > 3000000 ||
      [file, label, target, reason].some((value) => value.length > 4608)
    ) {
      partial = true;
      return;
    }
    const row = {
      kind,
      file,
      label,
      target,
      state,
      reason,
      line: proof?.start.line ?? 1,
      column: proof?.start.column ?? 1,
    };
    if ((bytes += Buffer.byteLength(JSON.stringify(row))) > 3000000) {
      partial = true;
      return;
    }
    if (proof && kind !== "module")
      source({ file: proof.file, ...proof.start });
    rows.push(row);
  };
  const modules = new Map(analysis.modules.map((m) => [m.path, m]));
  const resolve = symbols(modules),
    routes = expressRoutes(analysis.modules);
  const out = new Map<string, Set<string>>(),
    incoming = new Map<string, Set<string>>();
  const links = (map: Map<string, Set<string>>, file: string) => {
    let set = map.get(file);
    if (!set) {
      set = new Set();
      map.set(file, set);
    }
    return set;
  };
  const models = new Map<string, string[]>();
  const refs: { from: string; name: string; proof: string }[] = [];
  for (const m of analysis.modules) {
    if (signal?.aborted) {
      partial = true;
      break;
    }
    const file = m.path;
    const uses = new Map<string, NonNullable<SourceModule["uses"]>>();
    for (const u of m.uses ?? []) {
      const list = uses.get(u.local) ?? [];
      list.push(u);
      uses.set(u.local, list);
    }
    for (const i of m.imports) {
      const r = i.resolution,
        dest = target(i);
      const state = r.status === "BUILTIN" ? "EXTERNAL" : r.status;
      const reason =
        r.status === "RESOLVED"
          ? r.method
          : r.status === "AMBIGUOUS"
            ? "Multiple inventory candidates"
            : r.status === "UNRESOLVED"
              ? "No supported local match"
              : r.status === "UNSUPPORTED"
                ? "Dynamic, excluded or unsupported mapping"
                : r.status;
      emit(
        "module",
        file,
        i.specifier ?? "Computed import",
        dest ?? (r.status === "RESOLVED" && "scope" in r ? r.scope : ""),
        i.kind + (i.typeOnly ? " type" : "") + " · " + reason,
        state,
        i.evidence,
      );
      if (!dest) continue;
      links(out, file).add(dest);
      links(incoming, dest).add(file);
      if (i.kind === "re-export") continue;
      for (const b of i.bindings) {
        const seen = uses.get(b.local) ?? [];
        const calls = new Map(
          seen.filter((u) => u.call).map((u) => [u.member, u]),
        );
        const names =
          b.imported === "*"
            ? new Set(seen.map((u) => u.member))
            : new Set([b.imported]);
        for (const name of names) {
          if (!name) continue;
          const resolved = resolve(dest, name, b.typeOnly);
          const call = calls.get(b.imported === "*" ? name : null);
          if (resolved.state === "RESOLVED") {
            const sep = resolved.value.lastIndexOf("#");
            const origin = resolved.value.slice(0, sep),
              symbol = resolved.value.slice(sep + 1);
            const parent = ids.get(origin),
              from = ids.get(file);
            const declaration = modules
              .get(origin)
              ?.exports.find((e) => e.name === symbol);
            if (parent && from && entities.has(parent) && declaration) {
              const id = systemKey("symbol", origin, symbol);
              if (!entities.has(id))
                add({
                  id,
                  parent,
                  kind: "EXPORTED_SYMBOL",
                  label: symbol,
                  observation: "static",
                  evidence: [
                    source({ file: origin, ...declaration.evidence.start }),
                  ],
                });
              connect(
                b.typeOnly ? "IMPORTS_TYPE" : "IMPORTS_SYMBOL",
                from,
                id,
                "derived",
                [source({ file, ...i.evidence.start })],
              );
              if (call && !b.typeOnly)
                connect("CALLS_SYMBOL", from, id, "potential", [
                  source({ file, ...call.evidence.start }),
                ]);
            }
          }
          emit(
            "symbol",
            file,
            b.imported === "*" ? b.local + "." + name : b.local,
            resolved.value,
            b.typeOnly
              ? "Type dependency"
              : call
                ? "Syntactic call"
                : "Imported binding",
            resolved.state,
            call?.evidence ?? i.evidence,
          );
        }
      }
    }
    for (const a of m.server.filter((v) => v.kind === "application")) {
      const result = routes(file, a.binding);
      emit(
        "adapter",
        file,
        "Express v1",
        a.binding,
        result.complete
          ? "Literal route registrations"
          : "Dynamic or incomplete route coverage",
        result.complete ? "RESOLVED" : "UNSUPPORTED",
        a.evidence,
      );
      for (const route of result.routes)
        emit(
          "endpoint",
          file,
          a.binding,
          route.method + " " + route.path,
          "Express v1 · static mount chain",
          "RESOLVED",
          route.evidence[0],
        );
    }
    for (const c of m.clients)
      emit(
        "client",
        file,
        c.client,
        c.method ?? "Unknown method",
        c.origin ? "Explicit origin" : "Relative origin",
        c.method ? "RESOLVED" : "UNSUPPORTED",
        c.evidence,
      );
    for (const c of m.configuration)
      if (c.kind === "environment")
        emit(
          "configuration",
          file,
          "Environment reference",
          c.name,
          "Name only",
          "RESOLVED",
          c.evidence,
        );
    if (m.database) {
      const complete =
        m.database.length && !m.database.some((d) => d.kind === "unsupported");
      emit(
        "adapter",
        file,
        "Mongoose v1",
        "MongoDB",
        "Local schema declarations",
        complete ? "RESOLVED" : "UNSUPPORTED",
        m.imports.find((i) => i.specifier === "mongoose")?.evidence,
      );
    }
    for (const d of m.database ?? []) {
      const id = systemKey("mongoose", file, d.name),
        owner = ids.get(file);
      emit(
        "database",
        file,
        d.kind,
        d.name +
          (d.kind === "relation" ? " -> " : d.kind === "operation" ? "." : "") +
          d.detail,
        "Mongoose v1 · static syntax",
        d.kind === "unsupported" ? "UNSUPPORTED" : "RESOLVED",
        d.evidence,
      );
      if (!owner || !entities.has(owner) || d.kind === "unsupported") continue;
      const proof = source({ file, ...d.evidence.start });
      if (d.kind === "model") {
        add({
          id,
          kind: "DATABASE_MODEL",
          label: d.name,
          parent: owner,
          observation: "static",
          evidence: [proof],
        });
        const list = models.get(d.name) ?? [];
        list.push(id);
        models.set(d.name, list);
        connect("DECLARES_MODEL", owner, id, "derived", [proof]);
      } else if (d.kind === "operation")
        connect("ACCESSES_MODEL", owner, id, "potential", [proof]);
      else refs.push({ from: id, name: d.detail, proof });
    }
  }
  for (const ref of refs) {
    const matches = models.get(ref.name);
    if (matches?.length === 1 && matches[0])
      connect("REFERENCES_MODEL", ref.from, matches[0], "potential", [
        ref.proof,
      ]);
  }
  const cycles = dependencyCycles(new ArchitectureGraph(graph), {
    nodeKinds: ["MODULE"],
    includeTypeOnly: true,
  });
  const sizes = new Map(
    cycles.components.flatMap((c) => c.map((id) => [id, c.length] as const)),
  );
  let steps = 60000;
  function reach(file: string, edges: Map<string, Set<string>>) {
    const queue = [{ file, d: 0 }],
      seen = new Set([file]);
    let depth = 0;
    for (const item of queue) {
      for (const next of edges.get(item.file) ?? []) {
        if (--steps < 0 || seen.size >= 256) return;
        if (!seen.has(next)) {
          seen.add(next);
          depth = item.d + 1;
          queue.push({ file: next, d: depth });
        }
      }
    }
    return { depth, count: seen.size - 1 };
  }
  const metrics = [...modules.keys()].map((file) => {
    const inbound = incoming.get(file)?.size ?? 0,
      outbound = out.get(file)?.size ?? 0;
    const depth = reach(file, out)?.depth,
      impact = reach(file, incoming)?.count;
    return { file, inbound, outbound, depth, impact };
  });
  metrics.sort((a, b) => b.inbound + b.outbound - a.inbound - a.outbound);
  for (const { file, inbound, outbound, depth, impact } of metrics) {
    const id = ids.get(file);
    emit(
      "metric",
      file,
      "Module degree",
      "In " +
        inbound +
        " · out " +
        outbound +
        " · depth " +
        (depth ?? "bounded") +
        " · impact " +
        (impact ?? "bounded") +
        " · SCC " +
        (sizes.get(id ?? "") ?? 1),
      "Structural dependencies including types",
      impact === undefined || depth === undefined ? "UNSUPPORTED" : "RESOLVED",
    );
  }
  const packages = new Map<string, Set<string>>();
  for (const r of relationships.values())
    if (
      r.kind === "DEPENDS_ON" &&
      entities.get(r.from)?.kind === "PACKAGE" &&
      entities.get(r.to)?.kind === "PACKAGE"
    )
      links(packages, r.from).add(r.to);
  for (const [id, list] of packages)
    emit(
      "metric",
      "package.json",
      entities.get(id)?.label ?? "Package",
      "Outgoing packages " + list.size,
      "Declared or derived coupling",
    );
  for (const doc of infrastructure.deployments) {
    const siblings = infrastructure.deployments.filter(
      (d) => posix.dirname(d.file) === posix.dirname(doc.file),
    );
    const base = siblings.find((d) =>
      /^(?:docker-)?compose\.ya?ml$/iu.test(posix.basename(d.file)),
    );
    const overlay = /^(?:docker-)?compose\.override\.ya?ml$/iu.test(
      posix.basename(doc.file),
    );
    const supported =
      overlay &&
      doc.environmentOnly &&
      siblings.length === 2 &&
      base?.complete &&
      base.file.replace(/\.ya?ml$/iu, "") ===
        doc.file.replace(/\.override\.ya?ml$/iu, "") &&
      !infrastructure.warnings.length &&
      doc.services.every((s) => base.services.some((b) => b.name === s.name));
    if (overlay && !supported)
      emit(
        "configuration",
        doc.file,
        "Compose override",
        "",
        "No unambiguous environment-only merge",
        "UNSUPPORTED",
      );
    for (const service of doc.services) {
      const loc = { file: doc.file, start: service.position };
      for (const key of service.environment)
        emit(
          "configuration",
          doc.file,
          service.name,
          key,
          "Declared environment name",
          "RESOLVED",
          loc,
        );
      if (supported) {
        const previous = base.services.find((b) => b.name === service.name);
        const keys = [
          ...new Set([
            ...(previous?.environment ?? []),
            ...service.environment,
          ]),
        ].sort();
        emit(
          "configuration",
          doc.file,
          service.name,
          keys.join(", "),
          "Base plus override names only · no runtime values",
          "RESOLVED",
          loc,
        );
      }
      for (const network of service.networks)
        emit(
          "configuration",
          doc.file,
          service.name,
          network,
          "Declared network",
          service.networkMode === "unknown" ? "UNSUPPORTED" : "RESOLVED",
          loc,
        );
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  for (const rule of policy.rules ?? []) {
    const { kind, scope, target, severity } = rule;
    const config = "stacksentry.config.json";
    const owner = ids.get(scope);
    const proof = source({ file: config, line: 1, column: 1 });
    const violations: { ids: string[]; evidence: string[] }[] = [];
    let uncertain = partial;
    if (kind === "forbid-cycle") {
      if (owner && sizes.has(owner))
        violations.push({ ids: [owner], evidence: [proof] });
      else if (!owner) uncertain = true;
    } else if (kind === "require-variable" || kind === "require-endpoint") {
      const endpoint = kind === "require-endpoint";
      const observed = rows.filter((r) => r.file === scope);
      if (
        !owner ||
        partial ||
        (endpoint &&
          (!observed.some((r) => r.label === "Express v1") ||
            observed.some(
              (r) => r.label === "Express v1" && r.state !== "RESOLVED",
            )))
      )
        uncertain = true;
      else if (
        !observed.some(
          (r) =>
            r.kind === (endpoint ? "endpoint" : "configuration") &&
            r.target === target &&
            (endpoint || r.label === "Environment reference"),
        )
      )
        violations.push({ ids: [owner], evidence: [proof] });
    } else {
      for (const edge of relationships.values()) {
        const a = entities.get(edge.from),
          b = entities.get(edge.to);
        if (!a || !b) continue;
        const applies =
          kind === "forbid-service"
            ? edge.kind === "COMMUNICATES_WITH" &&
              edge.certainty === "declared" &&
              a.kind === "SERVICE" &&
              b.kind === "SERVICE" &&
              a.label === scope &&
              b.label === target
            : kind === "forbid-layer"
              ? edge.kind === "DEPENDS_ON" &&
                a.kind === "MODULE" &&
                b.kind === "MODULE" &&
                a.label.startsWith(scope + "/") &&
                b.label.startsWith(target + "/")
              : edge.kind === "DEPENDS_ON" &&
                a.kind === "PACKAGE" &&
                b.kind === "PACKAGE" &&
                a.label === scope &&
                (kind === "forbid-package"
                  ? b.label === target
                  : b.label !== target);
        if (applies)
          violations.push({
            ids: [a.id, b.id],
            evidence: [proof, ...edge.evidence],
          });
      }
    }
    const suppressed =
      rule.suppress && (!rule.suppress.until || rule.suppress.until >= today);
    const title = kind + " " + scope + " → " + target;
    emit(
      "policy",
      config,
      title,
      violations.length
        ? suppressed
          ? "Suppressed"
          : "Violation"
        : uncertain
          ? "Incomplete"
          : "No observed violation",
      severity + (suppressed ? " · reason recorded in policy" : ""),
      !violations.length && uncertain ? "UNSUPPORTED" : "RESOLVED",
    );
    if (!suppressed)
      for (const v of violations.slice(0, 64)) {
        const f = finding(
          "governance-" + kind,
          title,
          "Review the rationale in the scoped policy and confirm static coverage.",
          v.ids,
          v.evidence,
          true,
        );
        f.severity = severity;
        f.id = systemKey(f.id, target, scope);
        findings.push(f);
      }
    if (violations.length > 64) partial = true;
  }
  return {
    projection: { schemaVersion: 1, partial, rows } satisfies Advanced,
    findings,
  };
}
