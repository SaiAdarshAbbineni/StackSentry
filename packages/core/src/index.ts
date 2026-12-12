export const workspaceName: string = "@stacksentry/core";
export { scanRepository } from "./scan.js";
export type {
  ScanOptions,
  ScanProgress,
  ScanReport,
  ScanStage,
  StageResult,
} from "./scan.js";
export { analyzeRepositoryProfile } from "./static-analysis.js";
export { ExtractionCache } from "@stacksentry/static-analysis";
export type {
  IncrementalStatistics,
  StaticAnalysisResult,
} from "@stacksentry/static-analysis";
export { profileRepository } from "./repository-profile.js";
export { watchableDirectories } from "./watchable-directories.js";
export type {
  SystemEntity,
  SystemModel,
  SystemRelationship,
  SystemFinding,
} from "./system-types.js";
export type { RepositoryProfile } from "./repository-profile.js";
export { readRepositoryText } from "./safe-reader.js";
export type { TextReadResult } from "./safe-reader.js";
export { discoverRepository, DiscoveryError } from "@stacksentry/discovery";
export { isIgnoredDirectory, isSensitiveName } from "@stacksentry/discovery";
export type {
  DiscoveryFile,
  DiscoveryOptions,
  DiscoveryResult,
  DiscoveryWarning,
} from "@stacksentry/discovery";
