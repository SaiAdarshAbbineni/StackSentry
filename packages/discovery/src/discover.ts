import fs from "node:fs/promises";
import { extname, join, parse, relative, resolve, sep } from "node:path";
import { isIgnoredDirectory, isSensitiveName } from "./ignore-policy.js";
import { DiscoveryError } from "./types.js";
import type {
  DirectoryIgnoreMatcher,
  DiscoveryFile,
  DiscoveryOptions,
  DiscoveryResult,
  DiscoveryWarning,
} from "./types.js";

const ENTRY_LIMIT = 250_000;
const WARNING_LIMIT = 100;

function validateLimit(value: number, maximum: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) {
    throw new DiscoveryError(
      "INVALID_OPTIONS",
      `${name} must be an integer between 0 and ${maximum}.`,
    );
  }
}

async function validateRoot(input: string): Promise<string> {
  if (
    typeof input !== "string" ||
    input.trim() === "" ||
    input.includes("\0")
  ) {
    throw new DiscoveryError(
      "INVALID_ROOT",
      "A valid repository path is required.",
    );
  }

  const absolute = resolve(input);
  const anchor = parse(absolute).root;
  const segments = relative(anchor, absolute).split(sep).filter(Boolean);
  let current = anchor;
  try {
    for (const segment of ["", ...segments]) {
      current = join(current, segment);
      const metadata = await fs.lstat(current);
      if (metadata.isSymbolicLink()) {
        throw new DiscoveryError(
          "ROOT_LINK",
          "The repository path contains a symbolic link or junction.",
        );
      }
      if (!metadata.isDirectory()) {
        throw new DiscoveryError(
          "ROOT_NOT_DIRECTORY",
          "The repository path is not a directory.",
        );
      }
    }
    const canonical = await fs.realpath(absolute);
    if (relative(absolute, canonical) !== "") {
      throw new DiscoveryError(
        "ROOT_LINK",
        "The repository path resolves through an unexpected location.",
      );
    }
    return canonical;
  } catch (error) {
    if (error instanceof DiscoveryError) throw error;
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new DiscoveryError(
        "ROOT_NOT_FOUND",
        "The repository directory does not exist.",
      );
    }
    throw new DiscoveryError(
      "ROOT_UNREADABLE",
      "The repository directory could not be accessed.",
    );
  }
}

interface Directory {
  absolute: string;
  path: string;
  depth: number;
  ignore: DirectoryIgnoreMatcher | undefined;
}

export async function discoverRepository(
  input: string,
  {
    maxFiles = 100_000,
    maxDepth = 64,
    signal,
    directoryIgnore,
    onDirectory,
  }: DiscoveryOptions = {},
): Promise<DiscoveryResult> {
  validateLimit(maxFiles, ENTRY_LIMIT, "maxFiles");
  validateLimit(maxDepth, 256, "maxDepth");
  const root = await validateRoot(input);
  const pending: Directory[] = [
    { absolute: root, path: "", depth: 0, ignore: undefined },
  ];
  const files: DiscoveryFile[] = [];
  const warnings: DiscoveryWarning[] = [];
  const statistics: DiscoveryResult["statistics"] = {
    filesDiscovered: 0,
    directoriesVisited: 0,
    entriesExamined: 0,
    ignored: { directories: 0, sensitiveFiles: 0, links: 0, gitignore: 0 },
    warningCount: 0,
  };

  function warn(code: DiscoveryWarning["code"]): void {
    statistics.warningCount++;
    if (warnings.length < WARNING_LIMIT) warnings.push({ code });
  }

  walk: while (pending.length > 0 && !signal?.aborted) {
    const directory = pending.pop();
    if (directory === undefined) break;
    const names: string[] = [];
    try {
      const metadata = await fs.lstat(directory.absolute, { bigint: true });
      if (
        !metadata.isDirectory() ||
        relative(directory.absolute, await fs.realpath(directory.absolute)) !==
          ""
      ) {
        if (metadata.isSymbolicLink()) statistics.ignored.links++;
        throw new Error("Directory changed.");
      }
      if (signal?.aborted) break;
      const handle = await fs.opendir(directory.absolute);
      statistics.directoriesVisited++;
      for await (const entry of handle) {
        if (signal?.aborted) break walk;
        if (statistics.entriesExamined === ENTRY_LIMIT) {
          warn("ENTRY_LIMIT");
          break walk;
        }
        statistics.entriesExamined++;
        names.push(entry.name);
      }
      const after = await fs.lstat(directory.absolute, { bigint: true });
      if (
        !after.isDirectory() ||
        after.ino !== metadata.ino ||
        after.dev !== metadata.dev ||
        relative(directory.absolute, await fs.realpath(directory.absolute)) !==
          ""
      ) {
        throw new Error("Directory changed during enumeration.");
      }
    } catch {
      if (directory.depth === 0) {
        throw new DiscoveryError(
          "ROOT_UNREADABLE",
          "The repository directory could not be read.",
        );
      }
      warn("CHILD_UNREADABLE");
      continue;
    }

    let ignore = directory.ignore;
    if (directoryIgnore && !signal?.aborted && names.includes(".gitignore")) {
      const policy = await directoryIgnore({
        root,
        directory: directory.path,
        depth: directory.depth,
        inherited: ignore,
        signal,
      });
      if (policy.warning) warn(policy.warning);
      ignore = policy.matcher ?? ignore;
    }
    if (onDirectory && !onDirectory(directory.path, ignore)) {
      warn("DIRECTORY_LIMIT");
      break;
    }
    const children: Directory[] = [];
    for (const name of names.sort()) {
      if (signal?.aborted) break walk;
      if (isSensitiveName(name)) {
        statistics.ignored.sensitiveFiles++;
        continue;
      }
      const absolute = join(directory.absolute, name);
      const path = directory.path === "" ? name : `${directory.path}/${name}`;
      let metadata;
      try {
        metadata = await fs.lstat(absolute);
      } catch {
        warn("ENTRY_UNAVAILABLE");
        continue;
      }
      if (signal?.aborted) break walk;
      if (metadata.isSymbolicLink()) {
        statistics.ignored.links++;
      } else if (metadata.isDirectory()) {
        if (isIgnoredDirectory(name)) {
          statistics.ignored.directories++;
        } else if (ignore?.(path, true)) {
          statistics.ignored.gitignore++;
        } else if (directory.depth >= maxDepth) {
          warn("DEPTH_LIMIT");
        } else {
          children.push({ absolute, path, depth: directory.depth + 1, ignore });
        }
      } else if (metadata.isFile()) {
        if (ignore?.(path, false)) {
          statistics.ignored.gitignore++;
          continue;
        }
        if (files.length === maxFiles) {
          warn("FILE_LIMIT");
          break walk;
        }
        files.push({
          path,
          extension: extname(name),
          sizeBytes: metadata.size,
        });
      } else {
        warn("UNSUPPORTED_ENTRY");
      }
    }

    for (const child of children.reverse()) pending.push(child);
  }

  files.sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
  );
  statistics.filesDiscovered = files.length;
  const status = signal?.aborted
    ? "cancelled"
    : statistics.warningCount > 0
      ? "partial"
      : "completed";
  return { root, status, files, warnings, statistics };
}
