import { sourceEvidenceId } from "@stacksentry/graph";
import { defaultRules, RuleLimit } from "./rules.js";
import type {
  DiagnosticInput,
  DiagnosticResult,
  DiagnosticRule,
  Finding,
} from "./types.js";
export type * from "./types.js";

export function runDiagnostics(
  input: DiagnosticInput,
  rules = defaultRules,
): DiagnosticResult {
  const snapshot = input.graph.serialize();
  const findings = new Map<string, Finding>();
  const catalogue = new Map(
    snapshot.evidence.map((entry) => [entry.id, entry]),
  );
  const used = new Set<string>();
  const warnings: DiagnosticResult["warnings"] = [];
  const statistics: DiagnosticResult["statistics"] = {
    rulesRun: 0,
    warningCount: 0,
    findings: 0,
    severity: { info: 0, warning: 0, error: 0 },
  };
  let partial =
    snapshot.status !== "completed" || input.analysis.status !== "completed";
  const cancelled = () =>
    input.signal?.aborted ||
    snapshot.status === "cancelled" ||
    input.analysis.status === "cancelled";
  for (const module of input.analysis.modules) {
    if (cancelled()) break;
    for (const item of [
      ...module.imports,
      ...module.server,
      ...module.clients,
      ...module.configuration,
    ]) {
      const source = item.evidence;
      const id = sourceEvidenceId(source);
      catalogue.set(id, { id, kind: "source", source });
    }
  }
  function warn(
    code: DiagnosticResult["warnings"][number]["code"],
    rule: DiagnosticRule,
  ) {
    partial = true;
    statistics.warningCount++;
    if (warnings.length < 100) warnings.push({ code, ruleId: rule.id });
  }

  outer: for (const rule of rules) {
    if (cancelled()) break;
    statistics.rulesRun++;
    try {
      let candidates = 0;
      for (const candidate of rule.run(input)) {
        if (cancelled()) break outer;
        if (++candidates > 10_000 || findings.size === 2000) {
          warn("DIAGNOSTIC_LIMIT", rule);
          break;
        }
        const entities = [...new Set(candidate.entities)].sort();
        const evidence = [...new Set(candidate.evidence)].sort();
        if (
          !candidate.title ||
          !candidate.description ||
          !candidate.recommendation ||
          !["info", "warning", "error"].includes(candidate.severity) ||
          !["observed", "supported", "advisory"].includes(
            candidate.certainty,
          ) ||
          entities.length === 0 ||
          evidence.length === 0 ||
          entities.some((id) => !input.graph.node(id)) ||
          evidence.some((id) => !catalogue.has(id))
        ) {
          warn("FINDING_INVALID", rule);
          continue;
        }
        const id = JSON.stringify([rule.id, rule.version, entities, evidence]);
        if (findings.has(id)) continue;
        findings.set(id, {
          ...candidate,
          id,
          ruleId: rule.id,
          ruleVersion: rule.version,
          entities,
          evidence,
        });
        statistics.severity[candidate.severity]++;
        for (const entry of evidence) used.add(entry);
      }
    } catch (error) {
      warn(
        error instanceof RuleLimit ? "DIAGNOSTIC_LIMIT" : "RULE_FAILED",
        rule,
      );
    }
  }
  statistics.findings = findings.size;
  return {
    status: cancelled() ? "cancelled" : partial ? "partial" : "completed",
    findings: [...findings.values()].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    ),
    evidence: [...used].sort().flatMap((id) => {
      const item = catalogue.get(id);
      return item ? [item] : [];
    }),
    warnings,
    statistics,
  };
}
