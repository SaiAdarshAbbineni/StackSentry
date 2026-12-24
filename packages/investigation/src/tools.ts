import { breadthFirst, impact, shortestPath } from "@stacksentry/graph";
import type {
  ArchitectureGraph,
  GraphEdge,
  GraphNode,
} from "@stacksentry/graph";
import type { ScanSnapshot } from "@stacksentry/storage";
import { InvestigationError, record } from "./provider.js";

export type InvestigationTool =
  | "get_repository_overview"
  | "search_architecture_entities"
  | "get_node_details"
  | "get_direct_dependencies"
  | "get_direct_dependents"
  | "get_transitive_dependencies"
  | "get_transitive_dependents"
  | "find_relationship_path"
  | "get_dependency_cycles"
  | "analyze_potential_impact"
  | "list_diagnostic_findings"
  | "get_finding_details"
  | "get_supporting_evidence"
  | "get_analysis_limitations";

const cycleRules = new Set(["circular-modules", "workspace-package-cycle"]);
export const categories = [
  "overview",
  "dependency",
  "diagnostic",
  "impact",
  "cycle",
  "package",
  "api",
  "improvement",
  "remediation",
] as const;
export type QuestionCategory = (typeof categories)[number];

export interface InvestigationScope {
  runtime?: {
    synthetic: boolean;
    rows: {
      eventId: string | null;
      sampleStatus: number | null;
      incomplete: boolean;
      from: number;
      to: number;
      state: string;
      requests: number;
      errors: number;
      medianMs: number | null;
      p95Ms: number | null;
      rules: string[];
    }[];
  };
  scanId: string;
  snapshot: ScanSnapshot;
  graph: ArchitectureGraph | null;
  comparison?: Record<
    string,
    { added: number; removed: number; changed: number }
  >;
}

export function invalid(): InvestigationError {
  return new InvestigationError(
    "INVALID",
    "Investigation input is outside the supported contract or scan scope.",
  );
}

export function checkAbort(signal: AbortSignal): void {
  if (signal.aborted)
    throw new InvestigationError("CANCELLED", "Investigation cancelled.");
}

function lexicalScore(value: string, question: string): number {
  const candidate = value.toLowerCase();
  const query = question.toLowerCase();
  if (candidate.length < 2 || !query.trim()) return 0;
  if (query === candidate) return 100;
  if (query.includes(candidate)) return 30;
  const terms = query.match(/[a-z\d_-]{3,}/gu) ?? [];
  return [...new Set(terms)].reduce((score, term) => {
    const parts = candidate.split(/[^a-z\d_-]+/u);
    return score + (parts.includes(term) ? 5 : 0);
  }, 0);
}

export function rank<T extends { id: string }>(
  items: readonly T[],
  score: (item: T) => number,
  limit: number,
  signal: AbortSignal,
): { items: T[]; truncated: boolean } {
  const matches: { item: T; score: number }[] = [];
  let count = 0;
  for (const item of items) {
    checkAbort(signal);
    const weight = score(item);
    if (weight <= 0) continue;
    count++;
    const position = matches.findIndex(
      (existing) =>
        weight > existing.score ||
        (weight === existing.score && item.id < existing.item.id),
    );
    if (position >= 0) matches.splice(position, 0, { item, score: weight });
    else if (matches.length < limit) matches.push({ item, score: weight });
    if (matches.length > limit) matches.pop();
  }
  return { items: matches.map(({ item }) => item), truncated: count > limit };
}

export function searchNodes(
  scope: InvestigationScope,
  query: string,
  limit: number,
  signal: AbortSignal,
) {
  return rank(
    scope.graph?.serialize().nodes ?? [],
    ({ properties }) =>
      Math.max(
        lexicalScore(properties.label, query),
        lexicalScore(properties.path ?? "", query),
        lexicalScore(properties.scope ?? "", query),
      ),
    limit,
    signal,
  );
}

export function searchFindings(
  scope: InvestigationScope,
  query: string,
  limit: number,
  signal: AbortSignal,
) {
  return rank(
    scope.snapshot.findings,
    (item) => {
      const rule = typeof item.ruleId === "string" ? item.ruleId : "";
      const title = typeof item.title === "string" ? item.title : "";
      return Math.max(lexicalScore(rule, query), lexicalScore(title, query));
    },
    limit,
    signal,
  );
}

export function getLimitations(scope: InvestigationScope): string[] {
  const result = ["Relationships are static. Runtime behavior is unknown."];
  if (
    scope.snapshot.report.status !== "completed" ||
    scope.graph?.serialize().status === "partial"
  )
    result.push(
      "This scan is incomplete. Missing evidence cannot establish absence.",
    );
  if (!scope.graph)
    result.push("No architecture graph is available for this scan.");
  return result;
}

export function runTool(
  scope: InvestigationScope,
  name: InvestigationTool,
  args: unknown,
  signal: AbortSignal,
): unknown {
  checkAbort(signal);
  const values = record(args);
  if (!values || values.scanId !== scope.scanId) throw invalid();
  const expected = (() => {
    switch (name) {
      case "get_repository_overview":
      case "get_analysis_limitations":
      case "get_dependency_cycles":
      case "list_diagnostic_findings":
        return [];
      case "search_architecture_entities":
        return ["query"];
      case "get_finding_details":
        return ["findingId"];
      case "get_supporting_evidence":
        return ["evidenceIds"];
      case "find_relationship_path":
        return ["nodeId", "targetId"];
      default:
        return ["nodeId"];
    }
  })();
  if (
    Object.keys(values).some(
      (key) => key !== "scanId" && !expected.includes(key),
    )
  )
    throw invalid();
  const graph = scope.graph;
  const requireNode = (value: unknown): GraphNode => {
    const node =
      typeof value === "string" && value.length <= 8192
        ? graph?.node(value)
        : undefined;
    if (!node) throw invalid();
    return node;
  };
  const cap = <T>(items: readonly T[]) => ({
    items: items.slice(0, 24),
    truncated: items.length > 24,
  });
  switch (name) {
    case "get_repository_overview": {
      const stored = graph?.serialize();
      return {
        status: scope.snapshot.report.status,
        nodes: stored?.nodes.length ?? 0,
        edges: stored?.edges.length ?? 0,
        findings: scope.snapshot.findings.length,
      };
    }
    case "search_architecture_entities":
      if (
        typeof values.query !== "string" ||
        values.query.length < 1 ||
        values.query.length > 500
      )
        throw invalid();
      return searchNodes(scope, values.query, 24, signal);
    case "get_analysis_limitations":
      return getLimitations(scope);
    case "list_diagnostic_findings":
      return cap(scope.snapshot.findings);
    case "get_dependency_cycles":
      return cap(
        scope.snapshot.findings.filter(
          ({ ruleId }) => typeof ruleId === "string" && cycleRules.has(ruleId),
        ),
      );
    case "get_finding_details": {
      const finding = scope.snapshot.findings.find(
        ({ id }) => values.findingId === id,
      );
      if (!finding) throw invalid();
      return {
        ...finding,
        evidence: cap(finding.evidence),
        entities: cap(finding.entities),
      };
    }
    case "get_supporting_evidence": {
      if (!Array.isArray(values.evidenceIds) || values.evidenceIds.length > 24)
        throw invalid();
      const ids: unknown[] = values.evidenceIds;
      return [...new Set(ids)].map((id) => {
        const evidence = scope.snapshot.evidence.find((item) => item.id === id);
        if (!evidence) throw invalid();
        return evidence;
      });
    }
    case "get_node_details":
      return requireNode(values.nodeId);
  }
  if (!graph) throw invalid();
  const { id } = requireNode(values.nodeId);
  const options = { maxVisited: 512, signal };
  const summarize = (edges: readonly GraphEdge[]) =>
    cap(
      edges
        .slice(0, 25)
        .map((edge) => ({ ...edge, evidence: cap(edge.evidence) })),
    );
  switch (name) {
    case "get_direct_dependencies":
      return summarize(graph.directDependencies(id));
    case "get_direct_dependents":
      return summarize(graph.directDependents(id));
    case "get_transitive_dependencies":
    case "get_transitive_dependents": {
      const direction =
        name === "get_transitive_dependencies" ? "outgoing" : "incoming";
      const result = breadthFirst(graph, id, { ...options, direction });
      const page = cap(
        [...result.distances]
          .filter(([node]) => node !== id)
          .map(([node, distance]) => ({ node, distance })),
      );
      return { ...page, truncated: page.truncated || result.truncated };
    }
    case "find_relationship_path": {
      const path = shortestPath(
        graph,
        id,
        requireNode(values.targetId).id,
        options,
      );
      return (path.nodes?.length ?? 0) > 24
        ? { nodes: null, edges: null, truncated: true }
        : path;
    }
    case "analyze_potential_impact": {
      const result = impact(graph, id, options);
      const page = cap(result.affected);
      return { ...page, truncated: page.truncated || result.truncated };
    }
    default:
      throw invalid();
  }
}
