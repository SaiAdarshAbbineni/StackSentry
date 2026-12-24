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

interface Config {
  aliases: Alias[];
  base?: string;
  invalid?: true;
}
const invalid: Config = { aliases: [], invalid: true };
export async function loadAliases(
  input: StaticAnalysisInput,
  inventory: ReadonlySet<string>,
) {
  const configs = new Map<string, Config>(),
    manifests = new Map<string, unknown>();
  let unsupported = false,
    remaining = 256;
  const safe = (path: string) =>
    validRelativePath(path) &&
    !path.split("/").includes("node_modules") &&
    inventory.has(path);
  async function read(file: string) {
    if (!safe(file) || --remaining < 0 || input.signal?.aborted) return;
    const r = await input.read(file, 65536, input.signal);
    return r.status === "ok" ? r.text : undefined;
  }
  async function config(path: string, depth = 0): Promise<Config> {
    if (depth >= 12 || !safe(path)) return invalid;
    const cached = configs.get(path);
    if (cached) return cached;
    configs.set(path, invalid);
    const raw = await read(path);
    if (!raw) return invalid;
    let parsed: ReturnType<typeof ts.parseConfigFileTextToJson>;
    try {
      parsed = ts.parseConfigFileTextToJson(path, raw);
    } catch {
      return invalid;
    }
    const value: unknown = parsed.config;
    if (parsed.error || !object(value)) return invalid;
    const folder = posix.dirname(path);
    let parent: Config = { aliases: [] };
    if (value.extends !== undefined) {
      if (
        typeof value.extends !== "string" ||
        !/^\.{1,2}\/[\w./-]+$/u.test(value.extends)
      )
        return invalid;
      const p = posix.join(folder, value.extends);
      parent = await config(p.endsWith(".json") ? p : p + ".json", depth + 1);
      if (parent.invalid) return invalid;
    }
    const opts = value.compilerOptions ?? {};
    if (!object(opts)) return invalid;
    let base = parent.base;
    if (opts.baseUrl !== undefined) {
      if (
        typeof opts.baseUrl !== "string" ||
        !/^[\w.-][\w./-]*$/u.test(opts.baseUrl)
      )
        return invalid;
      base = posix.join(folder, opts.baseUrl).replace(/\/$/u, "");
      if (base !== "." && !validRelativePath(base)) return invalid;
    }
    let aliases = parent.aliases;
    if (opts.paths !== undefined) {
      if (!object(opts.paths) || Object.keys(opts.paths).length > 128)
        return invalid;
      aliases = [];
      for (const [pattern, paths] of Object.entries(opts.paths)) {
        if (
          !/^[\w@#./*-]{1,200}$/u.test(pattern) ||
          pattern.split("*").length > 2 ||
          !Array.isArray(paths) ||
          !paths.length ||
          paths.length > 8
        )
          return invalid;
        const targets: string[] = [];
        for (const target of paths as unknown[]) {
          if (
            typeof target !== "string" ||
            !/^[\w@.*-][\w@./*-]{0,299}$/u.test(target) ||
            target.split("*").length > 2
          )
            return invalid;
          const normalized = posix.join(base ?? folder, target);
          if (!validRelativePath(normalized)) return invalid;
          targets.push(normalized);
        }
        aliases.push({ pattern, targets });
      }
    }
    const entry: Config = { aliases, ...(base ? { base } : {}) };
    configs.set(path, entry);
    return entry;
  }
  for (const file of [...inventory].sort()) {
    if (!/(?:^|\/)tsconfig\.json$/u.test(file)) continue;
    const entry = await config(file);
    if (entry.invalid) unsupported = true;
  }
  for (const pkg of input.packages) {
    if (!pkg.name) continue;
    const file = posix.join(pkg.scope, "package.json");
    if (!inventory.has(file)) continue;
    const raw = await read(file);
    try {
      const manifest: unknown = raw ? JSON.parse(raw) : null;
      if (!object(manifest)) manifests.set(pkg.scope, null);
      else if (Object.hasOwn(manifest, "exports"))
        manifests.set(pkg.scope, manifest.exports);
    } catch {
      manifests.set(pkg.scope, null);
    }
  }
  return { aliases: { configs, manifests }, unsupported };
}

function exported(
  value: unknown,
  key: string,
  requireMode: boolean,
): string | undefined {
  let entry = value;
  if (object(value) && Object.keys(value).some((k) => k.startsWith("."))) {
    if (
      !Object.keys(value).every((k) => k.startsWith(".")) ||
      !Object.hasOwn(value, key)
    )
      return;
    entry = value[key];
  } else if (key !== ".") return;
  if (object(entry)) {
    const keys = Object.keys(entry);
    if (
      keys.some((k) => !["import", "require", "default", "types"].includes(k))
    )
      return;
    const selected = keys.find(
      (k) => k === "default" || k === (requireMode ? "require" : "import"),
    );
    if (!selected) return;
    entry = entry[selected];
  }
  if (
    typeof entry === "string" &&
    /^\.\/[\w./-]+$/u.test(entry) &&
    validRelativePath(entry.slice(2)) &&
    !entry.split("/").includes("node_modules")
  )
    return entry;
  return;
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
  inputs: Awaited<ReturnType<typeof loadAliases>>["aliases"],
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
    if (!validRelativePath(path) || path.split("/").includes("node_modules"))
      return unsupported;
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

  return (
    file: string,
    specifier: string | null,
    kind = "static",
  ): ModuleResolution => {
    if (!specifier || specifier.split("/").includes("node_modules"))
      return unsupported;
    if (isBuiltin(specifier)) return { status: "BUILTIN" };
    if (
      specifier.startsWith("./") ||
      specifier.startsWith("../") ||
      specifier === "." ||
      specifier === ".."
    ) {
      return local(posix.join(posix.dirname(file), specifier), "relative");
    }
    let folder = posix.dirname(file);
    while (
      folder !== "." &&
      !inputs.configs.has(posix.join(folder, "tsconfig.json"))
    )
      folder = posix.dirname(folder);
    const settings = inputs.configs.get(posix.join(folder, "tsconfig.json"));
    if (
      settings?.invalid ||
      specifier
        .split("/")
        .some(
          (part) => part === ".." || part === "." || part === "node_modules",
        )
    )
      return unsupported;
    const aliases = settings?.aliases ?? [];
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
    if (settings?.base) {
      const based = local(posix.join(settings.base, specifier), "alias");
      if (based.status !== "UNSUPPORTED") return based;
    }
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
    if (workspace?.[0] && inputs.manifests.has(workspace[0].scope)) {
      const scope = workspace[0].scope;
      const target = exported(
        inputs.manifests.get(scope),
        "." + specifier.slice(name.length),
        kind === "require" || (kind !== "dynamic" && /\.c[jt]s$/u.test(file)),
      );
      if (!target) return unsupported;
      const entry = local(posix.join(scope, target), "alias");
      return entry.status === "RESOLVED" && "target" in entry
        ? {
            status: "RESOLVED",
            method: "workspace-package",
            scope,
            target: entry.target,
          }
        : entry;
    }
    if (workspace?.[0] && specifier !== name) return unsupported;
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
