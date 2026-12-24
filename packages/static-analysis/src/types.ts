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
  | {
      status: "RESOLVED";
      scope: string;
      target?: string;
      method: "workspace-package";
    }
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
      host?: "loopback" | "all-interfaces" | "unsupported";
      constant?: SourceEvidence;
      conditional?: true;
      evidence: SourceEvidence;
    }
  | {
      kind: "listen-unresolved";
      binding: string;
      variable?: string;
      evidence: SourceEvidence;
    }
  | {
      kind: "base-url" | "vite-proxy";
      origin: string;
      evidence: SourceEvidence;
    };

export interface SourceModule {
  path: string;
  declarationFile: boolean;
  uses?: {
    local: string;
    member: string | null;
    call: boolean;
    evidence: SourceEvidence;
  }[];
  database?: {
    kind: "model" | "relation" | "operation" | "unsupported";
    name: string;
    detail: string;
    evidence: SourceEvidence;
  }[];
  imports: ImportReference[];
  exports: ExportReference[];
  declarations: SourceDeclaration[];
  server: ServerIndicator[];
  clients: ClientIndicator[];
  configuration: ConfigurationIndicator[];
}

export interface SourceObservations extends Omit<SourceModule, "imports"> {
  imports: Omit<ImportReference, "resolution">[];
}

export type CacheLookup =
  | { reason: "missing" | "changed" | "incompatible"; validationMs?: number }
  | {
      reason: "hit";
      nodes: number;
      observations: SourceObservations;
      validationMs?: number;
    };

export interface SourceObservationCache {
  lookup(repository: string, path: string, hash: string): CacheLookup;
  remember(
    repository: string,
    path: string,
    hash: string,
    nodes: number,
    observations: SourceObservations,
  ): void;
  removeMissing(repository: string, current: ReadonlySet<string>): number;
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
  incremental?: {
    repository: string;
    cache: SourceObservationCache;
    refresh?: boolean;
  };
}

export interface IncrementalStatistics {
  validationMs: number;
  readMs: number;
  astMs: number;
  extractionMs: number;
  resolutionMs: number;
  cacheWriteMs: number;
  newlyParsed: number;
  reused: number;
  removedFromInventory: number;
  misses: { missing: number; changed: number; incompatible: number };
  fingerprintMs: number;
  lookupMs: number;
  parseMs: number;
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
  incremental?: IncrementalStatistics;
  statistics: {
    candidates: number;
    parsed: number;
    nodes: number;
    evidence: number;
    warningCount: number;
  };
}
