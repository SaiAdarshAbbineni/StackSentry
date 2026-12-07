export type AnalysisStatus = "completed" | "partial" | "cancelled";

export interface SourceEvidence {
  file: string;
  start: { line: number; column: number };
  end: { line: number; column: number };
  method: "typescript-ast";
  category:
    "import" | "export" | "declaration" | "server" | "client" | "configuration";
}

export type ModuleResolution =
  | { status: "RESOLVED"; target: string; method: "relative" | "alias" }
  | { status: "RESOLVED"; scope: string; method: "workspace-package" }
  | { status: "EXTERNAL" | "BUILTIN" | "UNRESOLVED" | "UNSUPPORTED" }
  | { status: "AMBIGUOUS"; candidates: string[] };

export interface ImportReference {
  kind: "static" | "dynamic" | "require" | "re-export";
  specifier: string | null;
  typeOnly: boolean;
  bindings: { imported: string; local: string; typeOnly: boolean }[];
  resolution: ModuleResolution;
  evidence: SourceEvidence;
}

export interface ExportReference {
  name: string;
  kind: "named" | "default" | "re-export" | "commonjs";
  typeOnly: boolean;
  evidence: SourceEvidence;
}

export interface SourceDeclaration {
  name: string;
  kind: "function" | "class" | "interface" | "type" | "variable" | "method";
  exported: boolean;
  evidence: SourceEvidence;
}

export interface ServerIndicator {
  kind: "application" | "router" | "route" | "mount" | "unresolved-routing";
  binding: string;
  method?: string;
  path?: string;
  router?: string;
  evidence: SourceEvidence;
}

export interface ClientIndicator {
  client: "fetch" | "axios";
  method: string | null;
  path: string;
  origin: string | null;
  evidence: SourceEvidence;
}

export type ConfigurationIndicator =
  | { kind: "environment"; name: string; evidence: SourceEvidence }
  | {
      kind: "listen-port";
      port: number;
      binding: string;
      evidence: SourceEvidence;
    }
  | { kind: "base-url"; origin: string; evidence: SourceEvidence };

export interface SourceModule {
  path: string;
  declarationFile: boolean;
  imports: ImportReference[];
  exports: ExportReference[];
  declarations: SourceDeclaration[];
  server: ServerIndicator[];
  clients: ClientIndicator[];
  configuration: ConfigurationIndicator[];
}

export interface AnalysisPackage {
  scope: string;
  name: string | null;
  dependencies: readonly string[];
  devDependencies: readonly string[];
}

export type AnalysisRead =
  | { status: "ok"; text: string }
  | {
      status:
        | "invalid-path"
        | "unreadable"
        | "unsupported"
        | "too-large"
        | "binary"
        | "cancelled";
    };

export interface StaticAnalysisInput {
  files: readonly string[];
  inventory: readonly string[];
  packages: readonly AnalysisPackage[];
  inventoryStatus: AnalysisStatus;
  isExcludedPath?(path: string): boolean;
  read(
    path: string,
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<AnalysisRead>;
  signal?: AbortSignal;
}

export interface StaticAnalysisResult {
  schemaVersion: 1;
  status: AnalysisStatus;
  modules: SourceModule[];
  warnings: {
    code:
      "SOURCE_READ" | "SOURCE_SYNTAX" | "SOURCE_LIMIT" | "CONFIG_UNSUPPORTED";
    file?: string;
  }[];
  statistics: {
    candidates: number;
    parsed: number;
    nodes: number;
    evidence: number;
    warningCount: number;
  };
}
