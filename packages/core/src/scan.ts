import type { SourceFingerprint } from "./safe-reader.js";
import { runDiagnostics } from "@stacksentry/diagnostics";
import type { DiagnosticResult } from "@stacksentry/diagnostics";
import { buildArchitectureGraph } from "@stacksentry/graph";
import type { GraphEvidence, GraphSnapshot } from "@stacksentry/graph";
import { DiscoveryError } from "@stacksentry/discovery";
import type { DiscoveryOptions } from "@stacksentry/discovery";
import type {
  AnalysisStatus,
  ExtractionCache,
  StaticAnalysisResult,
} from "@stacksentry/static-analysis";
import { profileRepository } from "./repository-profile.js";
import type { RepositoryProfile } from "./repository-profile.js";
import { analyzeRepositoryProfile } from "./static-analysis.js";
import { analyzeInfrastructure } from "./infrastructure.js";
import { deriveSystem } from "./system-model.js";
import { readArchitecturePolicy } from "./system-policy.js";
import type { SystemModel } from "./system-types.js";

const stageNames = [
  "discovery",
  "profiling",
  "static-analysis",
  "graph",
  "diagnostics",
] as const;
export type ScanStage = (typeof stageNames)[number];
export interface StageResult {
  stage: ScanStage;
  status: AnalysisStatus | "failed" | "skipped";
  durationMs: number;
}
export type ScanProgress =
  | { type: "STAGE_STARTED"; stage: ScanStage }
  | { type: "STAGE_COMPLETED" | "STAGE_FAILED"; result: StageResult }
  | { type: "SCAN_CANCELLED" };

export interface ScanOptions extends Omit<DiscoveryOptions, "directoryIgnore"> {
  onProgress?: (event: ScanProgress) => void;
  extractionCache?: ExtractionCache;
  refreshExtractionCache?: boolean;
}

export interface ScanReport {
  fingerprints?: SourceFingerprint[];
  schemaVersion: 1;
  status: AnalysisStatus | "failed";
  stages: StageResult[];
  profile: RepositoryProfile | null;
  staticAnalysis: StaticAnalysisResult | null;
  graph: GraphSnapshot | null;
  graphSummary: { nodes: number; edges: number } | null;
  diagnostics: DiagnosticResult | null;
  system?: SystemModel;
  evidence: GraphEvidence[];
  warnings: { stage: ScanStage; code: string }[];
  warningCount: number;
  durationMs: number;
}

export async function scanRepository(
  root: string,
  options: ScanOptions = {},
): Promise<ScanReport> {
  const started = performance.now();
  const {
    onProgress,
    extractionCache,
    refreshExtractionCache,
    ...discoveryOptions
  } = options;
  const fingerprints: NonNullable<ScanReport["fingerprints"]> = [];
  const capture = (file: (typeof fingerprints)[number]) => {
    if (
      fingerprints.length < 128 &&
      /^(?:compose\.ya?ml|stacksentry\.config\.json|[a-zA-Z][a-zA-Z0-9_-]{0,63}\.[jt]s)$/u.test(
        file.path,
      )
    )
      fingerprints.push(file);
  };
  const stages: StageResult[] = [];
  const failures: ScanReport["warnings"] = [];
  let current: ScanStage = "discovery";
  let stageStart = started;
  let reportProgress = onProgress;
  function emit(event: ScanProgress): void {
    try {
      reportProgress?.(event);
    } catch {
      failures.push({ stage: current, code: "PROGRESS_LISTENER_FAILED" });
      reportProgress = undefined;
    }
  }
  function start(stage: ScanStage): void {
    current = stage;
    stageStart = performance.now();
    emit({ type: "STAGE_STARTED", stage });
  }
  function finish(status: StageResult["status"]): void {
    const result = {
      stage: current,
      status,
      durationMs: Number((performance.now() - stageStart).toFixed(1)),
    };
    stages.push(result);
    emit({
      type: status === "failed" ? "STAGE_FAILED" : "STAGE_COMPLETED",
      result,
    });
  }
  function failed(error: unknown): void {
    failures.push({
      stage: current,
      code: error instanceof DiscoveryError ? error.code : "STAGE_FAILED",
    });
    finish("failed");
  }
  let profile: RepositoryProfile | null = null;
  let staticAnalysis: StaticAnalysisResult | null = null;
  let graph: GraphSnapshot | null = null;
  let diagnostics: DiagnosticResult | null = null;
  let system: SystemModel | undefined;
  start("discovery");
  try {
    profile = await profileRepository(root, discoveryOptions, (status) => {
      finish(status);
      start("profiling");
    });
    finish(profile.status);
  } catch (error) {
    failed(error);
  }
  const signal = options.signal;
  if (profile && profile.status !== "cancelled" && !signal?.aborted) {
    start("static-analysis");
    try {
      staticAnalysis = await analyzeRepositoryProfile(
        profile,
        signal,
        extractionCache,
        refreshExtractionCache,
        capture,
      );
      finish(staticAnalysis.status);
    } catch (error) {
      failed(error);
    }
    if (
      staticAnalysis &&
      staticAnalysis.status !== "cancelled" &&
      !signal?.aborted
    ) {
      start("graph");
      try {
        const architecture = buildArchitectureGraph({
          analysis: staticAnalysis,
          status: profile.status,
          packages: profile.packages,
          ...(signal ? { signal } : {}),
        });
        graph = architecture.serialize();
        if (graph.status !== "cancelled" && !signal?.aborted) {
          const paths = profile.files.map(({ path }) => path);
          const [infrastructure, policy] = await Promise.all([
            analyzeInfrastructure(profile.root, paths, signal, capture),
            readArchitecturePolicy(profile.root, paths, signal, capture),
          ]);
          system = deriveSystem(
            graph,
            staticAnalysis,
            infrastructure,
            policy,
            signal,
          );
        }
        finish(graph.status);
        if (graph.status !== "cancelled" && !signal?.aborted) {
          start("diagnostics");
          try {
            diagnostics = runDiagnostics({
              graph: architecture,
              analysis: staticAnalysis,
              packages: profile.packages,
              workspaces: profile.workspaces,
              ...(signal ? { signal } : {}),
            });
            finish(diagnostics.status);
          } catch (error) {
            failed(error);
          }
        }
      } catch (error) {
        failed(error);
      }
    }
  }

  let status: ScanReport["status"] = "completed";
  if (signal?.aborted || stages.some((stage) => stage.status === "cancelled")) {
    status = "cancelled";
    emit({ type: "SCAN_CANCELLED" });
  } else if (stages.some((stage) => stage.status === "failed"))
    status = "failed";
  else if (
    stages.some((stage) => stage.status === "partial") ||
    failures.length > 0
  )
    status = "partial";

  for (const stage of stageNames.slice(stages.length))
    stages.push({ stage, status: "skipped", durationMs: 0 });
  const warnings: ScanReport["warnings"] = [...failures];
  const evidence = new Map<string, GraphEvidence>();
  if (profile) {
    warnings.push(
      ...profile.warnings.map(({ code }) => ({
        stage: code.startsWith("MANIFEST_")
          ? ("profiling" as const)
          : ("discovery" as const),
        code,
      })),
    );
  }
  if (staticAnalysis)
    warnings.push(
      ...staticAnalysis.warnings.map(({ code }) => ({
        stage: "static-analysis" as const,
        code,
      })),
    );
  if (graph) {
    warnings.push(
      ...graph.warnings.map((code) => ({ stage: "graph" as const, code })),
    );
    for (const item of graph.evidence) evidence.set(item.id, item);
  }
  if (diagnostics) {
    warnings.push(
      ...diagnostics.warnings.map(({ code }) => ({
        stage: "diagnostics" as const,
        code,
      })),
    );
    for (const item of diagnostics.evidence) evidence.set(item.id, item);
  }
  return {
    schemaVersion: 1,
    status,
    stages,
    profile,
    staticAnalysis,
    graph,
    graphSummary: graph
      ? { nodes: graph.nodes.length, edges: graph.edges.length }
      : null,
    diagnostics,
    ...(system ? { system } : {}),
    ...(system?.findings.some((f) => f.portFacts)
      ? { fingerprints }
      : fingerprints.some((file) => file.path === "stacksentry.config.json")
        ? {
            fingerprints: fingerprints.filter(
              (file) => file.path === "stacksentry.config.json",
            ),
          }
        : {}),
    evidence: [...evidence.values()],
    warnings,
    warningCount:
      failures.length +
      (profile?.warningCount ?? 0) +
      (staticAnalysis?.statistics.warningCount ?? 0) +
      (graph?.warnings.length ?? 0) +
      (diagnostics?.statistics.warningCount ?? 0),
    durationMs: Number((performance.now() - started).toFixed(1)),
  };
}
