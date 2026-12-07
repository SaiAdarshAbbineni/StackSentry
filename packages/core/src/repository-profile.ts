import { discoverRepository } from "@stacksentry/discovery";
import type {
  DiscoveryOptions,
  DiscoveryResult,
  DiscoveryWarning,
} from "@stacksentry/discovery";
import { classifyFile, summarizeFiles } from "./classification.js";
import type {
  ClassifiedFile,
  FileCategory,
  LanguageStatistic,
} from "./classification.js";
import { createGitIgnorePolicy } from "./git-ignore.js";
import { analyzeManifest } from "./package-analysis.js";
import type {
  DependencyEvidence,
  PackageInventory,
  TechnologyIndicator,
} from "./package-analysis.js";
import { readRepositoryText } from "./safe-reader.js";

type ProfileWarning =
  | DiscoveryWarning
  | {
      code:
        | "MANIFEST_UNREADABLE"
        | "MANIFEST_TOO_LARGE"
        | "MANIFEST_INVALID"
        | "MANIFEST_FIELD_INVALID"
        | "MANIFEST_FIELD_LIMIT"
        | "MANIFEST_LIMIT";
    };

export interface RepositoryProfile {
  schemaVersion: 1;
  root: string;
  status: DiscoveryResult["status"];
  discoveryStatus: DiscoveryResult["status"];
  statistics: DiscoveryResult["statistics"];
  files: ClassifiedFile[];
  categories: Record<FileCategory, number>;
  languages: LanguageStatistic[];
  packages: PackageInventory[];
  technologies: TechnologyIndicator[];
  workspaces: { manifest: string; patterns: string[] }[];
  evidence: DependencyEvidence[];
  warnings: ProfileWarning[];
  warningCount: number;
}

export async function profileRepository(
  root: string,
  options: Omit<DiscoveryOptions, "directoryIgnore"> = {},
  onDiscovery?: (status: DiscoveryResult["status"]) => void,
): Promise<RepositoryProfile> {
  const discovery = await discoverRepository(root, {
    ...options,
    directoryIgnore: createGitIgnorePolicy(),
  });
  onDiscovery?.(discovery.status);
  const files = discovery.files.map(classifyFile);
  const { categories, languages } = summarizeFiles(files);
  const packages: PackageInventory[] = [];
  const technologies: TechnologyIndicator[] = [];
  const warnings: ProfileWarning[] = [...discovery.warnings];
  let warningCount = discovery.statistics.warningCount;
  let manifestCount = 0;
  let cancelled = discovery.status === "cancelled";
  function warn(code: ProfileWarning["code"]): void {
    warningCount++;
    if (warnings.length < 100) warnings.push({ code });
  }

  for (const file of files) {
    if (cancelled || options.signal?.aborted) break;
    if (file.path.split("/").at(-1) !== "package.json") continue;
    if (manifestCount === 256) {
      warn("MANIFEST_LIMIT");
      break;
    }
    manifestCount++;
    const read = await readRepositoryText(
      discovery.root,
      file.path,
      256 * 1024,
      options.signal,
    );
    if (read.status === "cancelled" || options.signal?.aborted) {
      cancelled = true;
      break;
    }
    if (read.status !== "ok") {
      warn(
        read.status === "too-large"
          ? "MANIFEST_TOO_LARGE"
          : read.status === "binary"
            ? "MANIFEST_INVALID"
            : "MANIFEST_UNREADABLE",
      );
      continue;
    }
    const analysis = analyzeManifest(read.text, file.path);
    if (!analysis) {
      warn("MANIFEST_INVALID");
      continue;
    }
    packages.push(analysis.inventory);
    technologies.push(...analysis.technologies);
    for (const code of analysis.warnings) warn(code);
  }

  return {
    schemaVersion: 1,
    root: discovery.root,
    status:
      cancelled || options.signal?.aborted
        ? "cancelled"
        : warningCount > 0
          ? "partial"
          : "completed",
    discoveryStatus: discovery.status,
    statistics: discovery.statistics,
    files,
    categories,
    languages,
    packages,
    technologies,
    evidence: technologies.map(({ evidence }) => evidence),
    workspaces: packages
      .filter(({ workspaces }) => workspaces.length > 0)
      .map(({ manifest, workspaces }) => ({ manifest, patterns: workspaces })),
    warnings,
    warningCount,
  };
}
