import ignore from "ignore";
import type {
  DirectoryIgnoreMatcher,
  DirectoryIgnorePolicy,
} from "@stacksentry/discovery";
import { readRepositoryText } from "./safe-reader.js";

const MAX_IGNORE_BYTES = 64 * 1024;
const MAX_FILE_RULES = 256;
const MAX_SCAN_RULES = 2048;
const MAX_IGNORE_FILES = 512;
const MAX_SCOPE_DEPTH = 64;

function rebasePattern(line: string, directory: string): string {
  if (directory === "") return line;
  const negated = line.startsWith("!");
  const pattern = negated ? line.slice(1) : line;
  const directoryPrefix = directory.replace(/[\\*?\[\]]/gu, "\\$&");
  const anchored =
    pattern.startsWith("/") || pattern.replace(/\/$/u, "").includes("/");
  const scoped = anchored ? pattern.replace(/^\//u, "") : `**/${pattern}`;
  return `${negated ? "!" : ""}/${directoryPrefix}/${scoped}`;
}

export function createGitIgnorePolicy(): DirectoryIgnorePolicy {
  let ruleCount = 0;
  let ignoreFiles = 0;
  const matchers = new WeakMap<
    DirectoryIgnoreMatcher,
    ReturnType<typeof ignore>
  >();

  return async ({ root, directory, depth, inherited, signal }) => {
    if (depth > MAX_SCOPE_DEPTH || ignoreFiles >= MAX_IGNORE_FILES)
      return { warning: "IGNORE_LIMIT" };
    ignoreFiles++;
    const path = directory === "" ? ".gitignore" : `${directory}/.gitignore`;
    const read = await readRepositoryText(root, path, MAX_IGNORE_BYTES, signal);
    if (read.status === "cancelled") return {};
    if (read.status === "too-large") return { warning: "IGNORE_LIMIT" };
    if (read.status === "binary") return { warning: "IGNORE_INVALID" };
    if (read.status !== "ok") return { warning: "IGNORE_UNREADABLE" };

    const lines = read.text
      .split(/\r?\n/u)
      .map((line) =>
        line.replace(/\r$/u, "").replace(/(?<!\\)((?:\\\\)*) +$/u, "$1"),
      )
      .filter((line) => line.trim() !== "" && !line.startsWith("#"));
    if (
      lines.length > MAX_FILE_RULES ||
      ruleCount + lines.length > MAX_SCAN_RULES ||
      lines.some(
        (line) =>
          line.length > 512 || (line.match(/[*?\[]/gu)?.length ?? 0) > 32,
      )
    ) {
      return { warning: "IGNORE_LIMIT" };
    }
    if (
      lines.some((line) => line === "!" || /(?<!\\)(?:\\\\)*\\$/u.test(line))
    ) {
      return { warning: "IGNORE_INVALID" };
    }
    if (lines.length === 0) return {};

    const matcher = ignore({ ignoreCase: false });
    const parent = inherited && matchers.get(inherited);
    if (parent) matcher.add(parent);
    matcher.add(lines.map((line) => rebasePattern(line, directory)));
    ruleCount += lines.length;
    const policy: DirectoryIgnoreMatcher = (entry, isDirectory) =>
      matcher.ignores(isDirectory ? `${entry}/` : entry);
    matchers.set(policy, matcher);
    return { matcher: policy };
  };
}
