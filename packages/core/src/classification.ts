import type { DiscoveryFile } from "@stacksentry/discovery";

export const fileCategories = [
  "source",
  "test",
  "configuration",
  "package-manifest",
  "lockfile",
  "documentation",
  "asset",
  "unknown",
] as const;
export type FileCategory = (typeof fileCategories)[number];

const scriptSyntax = new Map([
  [".js", "javascript"],
  [".jsx", "jsx"],
  [".mjs", "javascript"],
  [".cjs", "javascript"],
  [".ts", "typescript"],
  [".tsx", "tsx"],
  [".mts", "typescript"],
  [".cts", "typescript"],
]);
const dataSyntax = new Map([
  [".json", "json"],
  [".yaml", "yaml"],
  [".yml", "yaml"],
  [".html", "html"],
  [".htm", "html"],
  [".css", "css"],
  [".md", "markdown"],
  [".markdown", "markdown"],
]);
const lockfiles = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
]);

export interface ClassifiedFile extends DiscoveryFile {
  category: FileCategory;
  syntax: string | null;
  isDeclaration: boolean;
  method: "filename-extension";
}

export interface LanguageStatistic {
  syntax: string;
  files: number;
  sizeBytes: number;
  method: "filename-extension";
}

export function classifyFile(file: DiscoveryFile): ClassifiedFile {
  const path = file.path.toLowerCase();
  const name = path.slice(path.lastIndexOf("/") + 1);
  const extension = file.extension.toLowerCase();
  const script = scriptSyntax.get(extension);
  const syntax = script ?? dataSyntax.get(extension) ?? null;
  const isDeclaration = /\.d\.(?:ts|mts|cts)$/u.test(name);
  const result: ClassifiedFile = {
    ...file,
    category: "unknown",
    syntax,
    isDeclaration,
    method: "filename-extension",
  };
  if (file.path.split("/").at(-1) === "package.json")
    result.category = "package-manifest";
  else if (lockfiles.has(name)) result.category = "lockfile";
  else if (name === "dockerfile" || name.startsWith("dockerfile.")) {
    result.category = "configuration";
    result.syntax = "dockerfile";
  } else if (isDeclaration) result.category = "source";
  else if (
    script &&
    (/(?:^|\/)(?:__tests__|tests?|specs?)\//u.test(path) ||
      /\.(?:test|spec)\.[^.]+$/u.test(name))
  )
    result.category = "test";
  else if (script && /\.config\.[^.]+$/u.test(name))
    result.category = "configuration";
  else if (script) result.category = "source";
  else if (
    syntax === "json" ||
    syntax === "yaml" ||
    name === ".gitignore" ||
    name === ".dockerignore"
  )
    result.category = "configuration";
  else if (
    syntax === "markdown" ||
    /^(?:readme|license|changelog|contributing)(?:\.txt)?$/u.test(name)
  )
    result.category = "documentation";
  else if (
    syntax === "html" ||
    syntax === "css" ||
    /\.(?:svg|png|gif|jpe?g|webp|ico|woff2?|avif)$/u.test(extension)
  )
    result.category = "asset";
  return result;
}

export function summarizeFiles(files: readonly ClassifiedFile[]) {
  const categories: Record<FileCategory, number> = {
    source: 0,
    test: 0,
    configuration: 0,
    "package-manifest": 0,
    lockfile: 0,
    documentation: 0,
    asset: 0,
    unknown: 0,
  };
  const languages = new Map<string, LanguageStatistic>();
  for (const file of files) {
    categories[file.category]++;
    if (file.syntax === null) continue;
    const row = languages.get(file.syntax) ?? {
      syntax: file.syntax,
      files: 0,
      sizeBytes: 0,
      method: file.method,
    };
    row.files++;
    row.sizeBytes += file.sizeBytes;
    languages.set(file.syntax, row);
  }
  return {
    categories,
    languages: [...languages.values()].sort((a, b) =>
      a.syntax < b.syntax ? -1 : a.syntax > b.syntax ? 1 : 0,
    ),
  };
}
