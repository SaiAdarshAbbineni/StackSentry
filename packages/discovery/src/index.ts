export { discoverRepository } from "./discover.js";
export { DiscoveryError } from "./types.js";
export { isIgnoredDirectory, isSensitiveName } from "./ignore-policy.js";
export type {
  DirectoryIgnoreMatcher,
  DirectoryIgnorePolicy,
  DiscoveryFile,
  DiscoveryOptions,
  DiscoveryResult,
  DiscoveryWarning,
} from "./types.js";
