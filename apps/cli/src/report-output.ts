import type { ScanReport } from "@stacksentry/core";

export function escapeDisplay(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (character) =>
    character
      .split("")
      .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
      .join(""),
  );
}

export function graphLine(report: ScanReport): string {
  const summary = report.graphSummary;
  return summary
    ? `Graph: ${summary.nodes} nodes, ${summary.edges} edges`
    : "Graph: unavailable";
}

export function diagnosticLines(report: ScanReport): string[] {
  const result = report.diagnostics;
  if (!result) return ["Diagnostics: unavailable"];
  const { info, warning, error } = result.statistics.severity;
  const catalogue = new Map(report.evidence.map((item) => [item.id, item]));
  return [
    `Findings: ${result.findings.length} (info: ${info}, warning: ${warning}, error: ${error})`,
    ...result.findings.map((finding) => {
      const item = finding.evidence[0];
      const evidence = item ? catalogue.get(item) : undefined;
      const location = !evidence
        ? ""
        : evidence.kind === "source"
          ? ` — ${escapeDisplay(evidence.source.file)}:${evidence.source.start.line}:${evidence.source.start.column}`
          : ` — ${escapeDisplay(evidence.manifest)}`;
      return `  [${finding.severity}/${finding.certainty}] ${finding.title}${location}`;
    }),
  ];
}
