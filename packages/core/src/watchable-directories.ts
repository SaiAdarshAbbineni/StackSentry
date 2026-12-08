import { discoverRepository } from "@stacksentry/discovery";
import type { DirectoryIgnoreMatcher } from "@stacksentry/discovery";
import { createGitIgnorePolicy } from "./git-ignore.js";

export async function watchableDirectories(root: string, signal: AbortSignal) {
  const directories = new Map<string, DirectoryIgnoreMatcher | undefined>();
  const result = await discoverRepository(root, {
    signal,
    maxFiles: 10_000,
    directoryIgnore: createGitIgnorePolicy(),
    onDirectory(path, ignore) {
      if (directories.size >= 128) return false;
      directories.set(path, ignore);
      return true;
    },
  });
  return { directories, complete: result.status === "completed" };
}
