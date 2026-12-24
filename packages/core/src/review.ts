import { createHash } from "node:crypto";
import type { ScanReport } from "./scan.js";
import { isSensitiveName } from "@stacksentry/discovery";
type Level = "info" | "warning" | "error";
type Location = { file: string; line: number; column: number };
type Origin = "base" | "head";
export type ReviewInput = Pick<ScanReport, "status" | "evidence" | "system"> & {
  graph: Pick<NonNullable<ScanReport["graph"]>, "nodes" | "edges"> | null;
  findings: NonNullable<ScanReport["diagnostics"]>["findings"];
};
export function input(r: ScanReport): ReviewInput {
  return { ...r, findings: r.diagnostics?.findings ?? [] };
}
const digest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 24);
export function publicFile(p: string) {
  return p.length <= 360 &&
    p
      .split("/")
      .every(
        (s) =>
          /^[\w@.+ -]+$/u.test(s) &&
          !/[. ]$/u.test(s) &&
          !isSensitiveName(s) &&
          !/(?:credential|secret|password|token|gh[pousr]_|sk-|AKIA|[a-z0-9]{32})/iu.test(
            s,
          ),
      )
    ? p
    : "redacted/" + digest(p);
}
export function observe(r: ReviewInput) {
  const sources = new Map<string, Location>();
  for (const e of r.evidence)
    sources.set(
      e.id,
      e.kind === "source"
        ? {
            file: e.source.file,
            line: e.source.start.line,
            column: e.source.start.column,
          }
        : { file: e.manifest, line: 1, column: 1 },
    );
  for (const p of r.system?.sources ?? [])
    sources.set(p.id, { file: p.file, line: p.line, column: p.column });
  const facts = new Map<
    string,
    { kind: string; file: string; to?: string; line: number; ref: string }
  >();
  let partial =
    r.status !== "completed" ||
    !r.graph ||
    r.system?.status !== "completed" ||
    !!r.system.advanced?.partial;
  const nodes = new Map(r.graph?.nodes.map((n) => [n.id, n]));
  const modules = new Set<string>();
  function fact(
    kind: string,
    file: string,
    value: unknown,
    line = 1,
    to?: string,
  ) {
    if (facts.size >= 30000) {
      partial = true;
      return;
    }
    const ref = digest([kind, file, value]);
    facts.set(ref, {
      kind,
      file: publicFile(file),
      line,
      ref,
      ...(to ? { to: publicFile(to) } : {}),
    });
  }
  const links = new Map<string, Set<string>>(),
    reverse = new Map<string, Set<string>>();
  function add(map: Map<string, Set<string>>, a: string, b: string) {
    const row = map.get(a) ?? new Set<string>();
    row.add(b);
    map.set(a, row);
  }
  for (const n of nodes.values())
    if (n.kind === "MODULE" && n.properties.path) {
      modules.add(n.properties.path);
      fact("module", n.properties.path, n.id);
    }
  for (const e of r.graph?.edges ?? []) {
    if (!["IMPORTS", "RE_EXPORTS", "DEPENDS_ON"].includes(e.kind)) continue;
    const a = nodes.get(e.from)?.properties.path,
      b = nodes.get(e.to)?.properties.path;
    if (!a) continue;
    fact(
      e.kind,
      a,
      [e.to, e.typeOnly],
      sources.get(e.evidence[0] ?? "")?.line,
      b,
    );
    if (b) {
      add(links, a, b);
      add(reverse, b, a);
    }
  }
  const related = new Map<string, Set<string>>();
  for (const svc of r.system?.deployment?.services ?? [])
    if (svc.module) add(related, svc.module, "service-" + digest(svc.name));
  for (const docker of r.system?.infrastructure.dockerfiles ?? []) {
    fact("Dockerfile", docker.file, docker.stages);
    add(related, docker.file, "Dockerfile");
  }
  for (const n of nodes.values())
    if (n.kind === "PACKAGE" && n.properties.path)
      add(related, n.properties.path, "package-" + digest(n.id));
  for (const p of r.system?.advanced?.rows ?? []) {
    if (p.kind === "policy" && p.state === "UNSUPPORTED") partial = true;
    if (["endpoint", "database", "configuration", "policy"].includes(p.kind)) {
      fact(p.kind, p.file, [p.label, p.target, p.state], p.line);
      add(related, p.file, p.kind + "-" + digest([p.label, p.target]));
    }
  }
  for (const d of r.system?.infrastructure.deployments ?? [])
    for (const s of d.services) {
      fact(
        "service",
        d.file,
        [
          s.name,
          s.image,
          s.ports.map((p) => [p.published, p.target]),
          s.networks,
          s.environment,
          s.dependsOn.map((x) => x.name),
          s.build,
        ],
        s.position.line,
      );
      add(related, d.file, "service-" + digest(s.name));
    }
  for (const e of r.system?.relationships ?? []) {
    if (
      ![
        "COMMUNICATES_WITH",
        "DEPENDS_ON",
        "REFERENCES_MODEL",
        "ACCESSES_MODEL",
        "BUILDS_FROM",
      ].includes(e.kind)
    )
      continue;
    const p = sources.get(e.evidence[0] ?? "");
    if (p) {
      fact(e.kind, p.file, [e.from, e.to], p.line);
      if (e.kind !== "DEPENDS_ON")
        add(related, p.file, e.kind + "-" + digest([e.from, e.to]));
    }
  }
  const findings = [...r.findings, ...(r.system?.findings ?? [])].map((f) => {
    const locations = f.evidence.flatMap((id) => {
      const p = sources.get(id);
      return p ? [{ ...p, file: publicFile(p.file) }] : [];
    });
    if (!locations.length) partial = true;
    const rule = /^[a-z][a-z0-9-]{0,100}$/u.test(f.ruleId)
      ? f.ruleId
      : "unknown-rule";
    if (rule === "unknown-rule" || locations.length !== f.evidence.length)
      partial = true;
    const guidance = rule.includes("cycle")
      ? "Review the cycle and remove an unnecessary dependency."
      : rule.includes("port")
        ? "Compare the container target with the declared listener."
        : rule.includes("api")
          ? "Check the registered path and HTTP method."
          : rule.startsWith("governance")
            ? "Review the scoped architecture rule and its rationale."
            : "Inspect the referenced dependency or declaration and rescan.";
    for (const p of f.evidence) {
      const loc = sources.get(p);
      if (loc) add(related, loc.file, rule);
    }
    return {
      key: digest([
        rule,
        f.ruleVersion,
        f.entities,
        rule.startsWith("governance") ? f.title : null,
      ]),
      rule,
      severity: f.severity,
      certainty: f.certainty,
      locations: locations.slice(0, 8),
      proof: digest([locations, f.severity, f.certainty, f.id]),
      guidance,
    };
  });
  return { partial, modules, links, reverse, related, findings, facts };
}
type Observations = ReturnType<typeof observe>;
export function impact(
  data: Observations,
  files: string[],
  side: Origin,
  signal?: AbortSignal,
) {
  const results: {
    side: Origin;
    changed: string;
    direct: string[];
    paths: string[][];
    affected: string[];
    limited: boolean;
  }[] = [];
  let budget = 10000;
  for (const file of new Set(files.slice(0, 128))) {
    signal?.throwIfAborted();
    const queue = [[file]],
      seen = new Set([file]),
      affected = new Set<string>();
    let limited = false;
    for (const chain of queue) {
      const p = chain.at(-1)!;
      for (const label of data.related.get(p) ?? []) affected.add(label);
      const owner = /^(apps|packages)\/([^/]+)/u.exec(p);
      if (owner) affected.add(owner[0]);
      for (const next of data.reverse.get(p) ?? []) {
        if (--budget < 0 || seen.size >= 128 || chain.length >= 16) {
          limited = true;
          break;
        }
        if (!seen.has(next)) {
          seen.add(next);
          queue.push([...chain, next]);
        }
      }
    }
    const direct = [...(data.links.get(file) ?? [])];
    results.push({
      side,
      changed: publicFile(file),
      direct: direct.slice(0, 128).map(publicFile),
      paths: queue.slice(1).map((row) => row.map(publicFile)),
      affected: [...affected].slice(0, 128).map(publicFile),
      limited:
        limited ||
        direct.length > 128 ||
        affected.size > 128 ||
        files.length > 128,
    });
  }
  return results;
}
export function review(
  head: Observations,
  base?: Observations,
  files: string[] = [],
  level: Level = "warning",
  signal?: AbortSignal,
) {
  const impacts = [
    ...impact(head, files, "head", signal),
    ...(base ? impact(base, files, "base", signal) : []),
  ];
  const partial =
    head.partial || !!base?.partial || impacts.some((i) => i.limited);
  const priorFindings = new Map(base?.findings.map((f) => [f.key, f]));
  const old = new Map(priorFindings);
  const evidenceFiles = new Set([...head.facts.values()].map((f) => f.file));
  const findings = head.findings.map((f) => {
    const prior = old.get(f.key);
    old.delete(f.key);
    const state = !base
      ? "observed"
      : prior
        ? prior.proof === f.proof
          ? "existing"
          : "changed-evidence"
        : base.partial
          ? "unknown"
          : "introduced";
    return { ...f, state, side: "head" };
  });
  for (const f of old.values()) {
    const missing =
      !f.locations.length ||
      f.locations.some(
        (p) => !head.modules.has(p.file) && !evidenceFiles.has(p.file),
      );
    findings.push({
      ...f,
      state: partial || missing ? "unknown" : "resolved",
      side: "base",
    });
  }
  const delta = (a: Observations, b: Observations) =>
    [...a.facts.values()].filter((f) => !b.facts.has(f.ref)).slice(0, 501);
  const added = base ? delta(head, base) : [],
    removed = base ? delta(base, head) : [];
  const ranks = { info: 0, warning: 1, error: 2 };
  const failures = findings.filter(
    (f) =>
      f.side === "head" &&
      ranks[f.severity] >= ranks[level] &&
      (!base ||
        ranks[priorFindings.get(f.key)?.severity ?? "info"] < ranks[level] ||
        ["introduced", "unknown"].includes(f.state)),
  );
  return {
    schemaVersion: 1 as const,
    coverage: partial ? "partial" : "completed",
    threshold: level,
    violations: failures.length,
    findings,
    impacts,
    changes: {
      uncertain: partial,
      truncated: added.length > 500 || removed.length > 500,
      added: added.slice(0, 500),
      removed: removed.slice(0, 500),
    },
  };
}
export type Review = ReturnType<typeof review>;
