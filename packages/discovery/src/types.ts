export interface DiscoveryOptions {
  maxFiles?: number;
  maxDepth?: number;
  signal?: AbortSignal;
  directoryIgnore?: DirectoryIgnorePolicy;
  onDirectory?: (
    path: string,
    ignore: DirectoryIgnoreMatcher | undefined,
  ) => boolean;
}

export type DirectoryIgnoreMatcher = (
  path: string,
  isDirectory: boolean,
) => boolean;
type IgnoreWarning = "IGNORE_LIMIT" | "IGNORE_INVALID" | "IGNORE_UNREADABLE";
export type DirectoryIgnorePolicy = (context: {
  root: string;
  directory: string;
  depth: number;
  inherited: DirectoryIgnoreMatcher | undefined;
  signal: AbortSignal | undefined;
}) => Promise<{ matcher?: DirectoryIgnoreMatcher; warning?: IgnoreWarning }>;

export interface DiscoveryFile {
  path: string;
  extension: string;
  sizeBytes: number;
}

export interface DiscoveryWarning {
  code:
    | "CHILD_UNREADABLE"
    | "ENTRY_UNAVAILABLE"
    | "UNSUPPORTED_ENTRY"
    | "FILE_LIMIT"
    | "DEPTH_LIMIT"
    | "ENTRY_LIMIT"
    | "DIRECTORY_LIMIT"
    | IgnoreWarning;
}

export interface DiscoveryResult {
  root: string;
  status: "completed" | "partial" | "cancelled";
  files: DiscoveryFile[];
  warnings: DiscoveryWarning[];
  statistics: {
    filesDiscovered: number;
    directoriesVisited: number;
    entriesExamined: number;
    ignored: {
      directories: number;
      sensitiveFiles: number;
      links: number;
      gitignore: number;
    };
    warningCount: number;
  };
}

export class DiscoveryError extends Error {
  constructor(
    readonly code:
      | "INVALID_OPTIONS"
      | "INVALID_ROOT"
      | "ROOT_NOT_FOUND"
      | "ROOT_NOT_DIRECTORY"
      | "ROOT_LINK"
      | "ROOT_UNREADABLE",
    message: string,
  ) {
    super(message);
    this.name = "DiscoveryError";
  }
}
