import { isBuiltin } from "node:module";
import { posix } from "node:path";
import ts from "typescript";
import type {
  AnalysisPackage,
  ModuleResolution,
  StaticAnalysisInput,
} from "./types.js";

const extensions = [
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mts",
  ".cts",
  ".mjs",
  ".cjs",
];
const substitutions = new Map([
  [".js", [".ts", ".tsx"]],
  [".jsx", [".tsx"]],
  [".mjs", [".mts"]],
  [".cjs", [".cts"]],
]);
const unsupported: ModuleResolution = { status: "UNSUPPORTED" };

export function validRelativePath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= 4096 &&
    !/[\\:\p{Cc}]/u.test(path) &&
    path
      .split("/")
      .every((part) => part !== "" && part !== "." && part !== "..")
  );
}

export function supportedSource(path: string): boolean {
  return (
    validRelativePath(path) &&
    extensions.includes(posix.extname(path).toLowerCase())
  );
}

interface Alias {
  pattern: string;
  targets: string[];
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function loadAliases(
  input: StaticAnalysisInput,
  hasRootConfig: boolean,
): Promise<{ aliases: Alias[]; unsupported: boolean }> {
  if (!hasRootConfig) return { aliases: [], unsupported: false };
  const read = await input.read("tsconfig.json", 64 * 1024, input.signal);
  if (read.status !== "ok")
    return { aliases: [], unsupported: read.status !== "cancelled" };
  const parsed = ts.parseConfigFileTextToJson("tsconfig.json", read.text);
  const config: unknown = parsed.config;
  if (parsed.error || !object(config))
    return { aliases: [], unsupported: true };
  const options = config.compilerOptions;
  if (options === undefined)
    return { aliases: [], unsupported: config.extends !== undefined };
  if (!object(options)) return { aliases: [], unsupported: true };
  const base = options.baseUrl ?? ".";
  if (
    typeof base !== "string" ||
    (base !== "." && !validRelativePath(base.replace(/^\.\//u, "")))
  ) {
    return { aliases: [], unsupported: true };
  }
  if (options.paths === undefined)
    return { aliases: [], unsupported: config.extends !== undefined };
  if (!object(options.paths)) return { aliases: [], unsupported: true };
  const entries = Object.entries(options.paths);
  let incomplete = config.extends !== undefined || entries.length > 128;
  const aliases: Alias[] = [];
  for (const [pattern, raw] of entries.slice(0, 128)) {
    if (
      !/^[\w@#./*-]{1,200}$/u.test(pattern) ||
      (pattern.match(/\*/gu)?.length ?? 0) > 1 ||
      !Array.isArray(raw) ||
      raw.length === 0 ||
      raw.length > 8
    ) {
      incomplete = true;
      continue;
    }
    const targets: string[] = [];
    for (const target of raw as unknown[]) {
      if (
        typeof target !== "string" ||
        !/^[\w@./*-]{1,300}$/u.test(target) ||
        (target.match(/\*/gu)?.length ?? 0) > 1 ||
        target.startsWith("/") ||
        target.split("/").includes("..")
      ) {
        incomplete = true;
        continue;
      }
      const normalized = posix.join(base, target);
      if (validRelativePath(normalized)) targets.push(normalized);
    }
    if (targets.length > 0) aliases.push({ pattern, targets });
  }
  return { aliases, unsupported: incomplete };
}

function aliasMatch(
  alias: Alias,
  name: string,
): { value: string; rank: number } | null {
  if (!alias.pattern.includes("*"))
    return alias.pattern === name ? { value: "", rank: 10_000 } : null;
  const [prefix = "", suffix = ""] = alias.pattern.split("*");
  return name.startsWith(prefix) &&
    name.endsWith(suffix) &&
    name.length >= prefix.length + suffix.length
    ? {
        value: name.slice(prefix.length, name.length - suffix.length),
        rank: prefix.length + suffix.length,
      }
    : null;
}

export function makeResolver(
  input: StaticAnalysisInput,
  inventory: ReadonlySet<string>,
  aliases: Alias[],
) {
  const named = new Map<string, AnalysisPackage[]>();
  const scoped = new Map<string, AnalysisPackage>();
  for (const pkg of input.packages) {
    scoped.set(pkg.scope, pkg);
    if (pkg.name) {
      const packages = named.get(pkg.name) ?? [];
      packages.push(pkg);
      named.set(pkg.name, packages);
    }
  }
  function local(path: string, method: "relative" | "alias"): ModuleResolution {
    if (!validRelativePath(path)) return unsupported;
    if (inventory.has(path))
      return supportedSource(path)
        ? { status: "RESOLVED", target: path, method }
        : unsupported;
    const extension = posix.extname(path);
    const suffixes = substitutions.get(extension) ?? [];
    const possibilities = extension
      ? suffixes.map((suffix) => path.slice(0, -extension.length) + suffix)
      : extensions.flatMap((suffix) => [
          path + suffix,
          posix.join(path, "index" + suffix),
        ]);
    const candidates = possibilities
      .filter((candidate) => inventory.has(candidate))
      .sort();
    const target = candidates[0];
    if (candidates.length > 1) return { status: "AMBIGUOUS", candidates };
    if (target) return { status: "RESOLVED", target, method };
    if (
      method !== "relative" ||
      input.isExcludedPath?.(path) ||
      input.inventoryStatus !== "completed" ||
      (extension && !extensions.includes(extension))
    )
      return unsupported;
    return { status: "UNRESOLVED" };
  }

  return (file: string, specifier: string | null): ModuleResolution => {
    if (!specifier) return unsupported;
    if (isBuiltin(specifier)) return { status: "BUILTIN" };
    if (
      specifier.startsWith("./") ||
      specifier.startsWith("../") ||
      specifier === "." ||
      specifier === ".."
    ) {
      return local(posix.join(posix.dirname(file), specifier), "relative");
    }
    const matches = aliases
      .flatMap((alias) => {
        const match = aliasMatch(alias, specifier);
        return match ? [{ alias, ...match }] : [];
      })
      .sort((a, b) => b.rank - a.rank);
    const matched = matches[0];
    if (matched) {
      const candidates = new Set<string>();
      for (const target of matched.alias.targets) {
        const resolved = local(target.replace("*", matched.value), "alias");
        if (resolved.status === "RESOLVED" && "target" in resolved)
          candidates.add(resolved.target);
        if (resolved.status === "AMBIGUOUS")
          for (const candidate of resolved.candidates)
            candidates.add(candidate);
      }
      const list = [...candidates].sort();
      if (list.length > 1) return { status: "AMBIGUOUS", candidates: list };
      if (list[0])
        return { status: "RESOLVED", target: list[0], method: "alias" };
      return unsupported;
    }
    if (!/^(?:@[\w.-]+\/)?[\w-][\w.-]*(?:\/[\w./-]+)?$/u.test(specifier))
      return unsupported;
    const name = specifier
      .split("/")
      .slice(0, specifier.startsWith("@") ? 2 : 1)
      .join("/");
    const workspace = named.get(name);
    if (workspace && workspace.length > 1)
      return {
        status: "AMBIGUOUS",
        candidates: workspace.map(({ scope }) => scope).sort(),
      };
    if (workspace?.[0])
      return {
        status: "RESOLVED",
        scope: workspace[0].scope,
        method: "workspace-package",
      };
    let scope = posix.dirname(file);
    while (true) {
      const pkg = scoped.get(scope);
      if (
        pkg &&
        (pkg.dependencies.includes(name) || pkg.devDependencies.includes(name))
      )
        return { status: "EXTERNAL" };
      if (scope === ".") return unsupported;
      scope = posix.dirname(scope);
    }
  };
}
