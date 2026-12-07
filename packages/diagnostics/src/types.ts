import type { ArchitectureGraph, GraphEvidence } from "@stacksentry/graph";
import type {
  AnalysisPackage,
  AnalysisStatus,
  StaticAnalysisResult,
} from "@stacksentry/static-analysis";

export interface DiagnosticInput {
  graph: ArchitectureGraph;
  analysis: StaticAnalysisResult;
  packages: readonly AnalysisPackage[];
  workspaces: readonly { manifest: string; patterns: readonly string[] }[];
  signal?: AbortSignal;
}
export interface FindingDetails {
  title: string;
  description: string;
  severity: "info" | "warning" | "error";
  certainty: "observed" | "supported" | "advisory";
  entities: string[];
  evidence: string[];
  recommendation: string;
  limitations: string[];
}
export interface Finding extends FindingDetails {
  id: string;
  ruleId: string;
  ruleVersion: number;
}
export interface DiagnosticRule {
  id: string;
  version: number;
  run(input: DiagnosticInput): Iterable<FindingDetails>;
}
export interface DiagnosticResult {
  status: AnalysisStatus;
  findings: Finding[];
  evidence: GraphEvidence[];
  warnings: {
    code: "RULE_FAILED" | "FINDING_INVALID" | "DIAGNOSTIC_LIMIT";
    ruleId: string;
  }[];
  statistics: {
    rulesRun: number;
    warningCount: number;
    findings: number;
    severity: Record<FindingDetails["severity"], number>;
  };
}
