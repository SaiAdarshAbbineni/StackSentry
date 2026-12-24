import type { Capture } from "./safe-reader.js";
import { analyzeSources } from "@stacksentry/static-analysis";
import type {
  ExtractionCache,
  StaticAnalysisResult,
} from "@stacksentry/static-analysis";
import { isIgnoredDirectory, isSensitiveName } from "@stacksentry/discovery";
import type { RepositoryProfile } from "./repository-profile.js";
import { readRepositoryText } from "./safe-reader.js";

export function analyzeRepositoryProfile(
  profile: RepositoryProfile,
  signal?: AbortSignal,
  cache?: ExtractionCache,
  refresh = false,
  capture?: Capture,
): Promise<StaticAnalysisResult> {
  const paths = profile.files.map(({ path }) => path);
  return analyzeSources({
    files: paths,
    inventory: paths,
    inventoryStatus: profile.status,
    isExcludedPath: (path) =>
      profile.statistics.ignored.gitignore > 0 ||
      path
        .split("/")
        .some(
          (segment) => isIgnoredDirectory(segment) || isSensitiveName(segment),
        ),
    packages: profile.packages,
    read: (path, maximum, readSignal) =>
      readRepositoryText(profile.root, path, maximum, readSignal, capture),
    ...(signal ? { signal } : {}),
    ...(cache
      ? { incremental: { cache, repository: profile.root, refresh } }
      : {}),
  });
}
