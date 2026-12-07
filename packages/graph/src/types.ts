import type {
  AnalysisStatus,
  SourceEvidence,
  StaticAnalysisResult,
} from "@stacksentry/static-analysis";

export const nodeKinds = [
  "REPOSITORY",
  "PACKAGE",
  "MODULE",
  "SOURCE_FILE",
  "DECLARATION",
  "EXTERNAL_DEPENDENCY",
  "API_ENDPOINT",
  "HTTP_CLIENT_REFERENCE",
  "CONFIGURATION_REFERENCE",
] as const;
export const edgeKinds = [
  "CONTAINS",
  "DECLARES",
  "IMPORTS",
  "RE_EXPORTS",
  "DEPENDS_ON",
  "DEFINES_ENDPOINT",
  "REFERENCES_ENDPOINT",
  "REFERENCES_CONFIGURATION",
] as const;
export type NodeKind = (typeof nodeKinds)[number];
export type EdgeKind = (typeof edgeKinds)[number];

export interface GraphNode {
  id: string;
  kind: NodeKind;
  properties: Readonly<{
    label: string;
    path?: string;
    scope?: string;
    method?: string;
    type?: string;
  }>;
}

export interface GraphEdge {
  id: string;
  kind: EdgeKind;
  from: string;
  to: string;
  typeOnly: boolean;
  basis: "structural" | "observed" | "inferred";
  evidence: readonly string[];
}

export type GraphEvidence =
  | { id: string; kind: "source"; source: SourceEvidence }
  | {
      id: string;
      kind: "manifest";
      manifest: string;
      dependency: string;
      section: "dependencies" | "devDependencies";
    };

export interface GraphSnapshot {
  schemaVersion: 1;
  status: AnalysisStatus;
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  evidence: readonly GraphEvidence[];
  warnings: readonly "GRAPH_LIMIT"[];
}

export interface GraphInput {
  status: AnalysisStatus;
  packages: readonly {
    scope: string;
    manifest: string;
    name: string | null;
    dependencies: readonly string[];
    devDependencies: readonly string[];
  }[];
  analysis: StaticAnalysisResult;
  signal?: AbortSignal;
  maxNodes?: number;
  maxEdges?: number;
}

export interface TraversalOptions {
  direction?: "outgoing" | "incoming";
  includeTypeOnly?: boolean;
  maxVisited?: number;
  signal?: AbortSignal;
}
