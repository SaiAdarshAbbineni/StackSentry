import type { ScanReport } from "@stacksentry/core";
import type { ScanSnapshot } from "@stacksentry/storage";

export function projectScan(
  report: ScanReport,
  mode: "full" | "incremental" = "full",
): ScanSnapshot {
  const { profile, staticAnalysis, graph, diagnostics } = report;
  const hiddenLabels = new Map([
    ["API_ENDPOINT", "Server route"],
    ["HTTP_CLIENT_REFERENCE", "Client reference"],
    ["CONFIGURATION_REFERENCE", "Configuration reference"],
  ]);
  return {
    schemaVersion: 1,
    ...(report.fingerprints ? { fingerprints: report.fingerprints } : {}),
    ...(report.system ? { system: report.system } : {}),
    report: {
      status: report.status,
      durationMs: report.durationMs,
      mode,
      warningCount: report.warningCount,
      stages: report.stages,
      warnings: report.warnings,
      profile: profile
        ? {
            status: profile.status,
            discoveryStatus: profile.discoveryStatus,
            statistics: profile.statistics,
            categories: profile.categories,
            languages: profile.languages,
            packageCount: profile.packages.length,
            technologies: profile.technologies.map(
              ({ technology, category, strength }) => ({
                technology,
                category,
                strength,
              }),
            ),
          }
        : null,
      staticAnalysis: staticAnalysis
        ? {
            status: staticAnalysis.status,
            statistics: staticAnalysis.statistics,
            ...(staticAnalysis.incremental
              ? { cache: staticAnalysis.incremental }
              : {}),
          }
        : null,
      diagnosticsSummary: diagnostics
        ? { status: diagnostics.status, statistics: diagnostics.statistics }
        : null,
      graphSummary: report.graphSummary,
    },
    graph: graph
      ? {
          schemaVersion: graph.schemaVersion,
          status: graph.status,
          warnings: graph.warnings,
          nodes: graph.nodes.map(({ id, kind, properties }) => ({
            id,
            kind,
            properties: {
              ...properties,
              label: hiddenLabels.get(kind) ?? properties.label,
            },
          })),
          edges: graph.edges.map((edge) => ({
            ...edge,
            evidence: [...edge.evidence],
          })),
        }
      : null,
    findings: diagnostics?.findings.map((finding) => ({ ...finding })) ?? [],
    evidence: report.evidence.map((item) => ({ ...item })),
  };
}
