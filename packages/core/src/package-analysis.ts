export interface PackageInventory {
  manifest: string;
  scope: string;
  name: string | null;
  packageManager: string | null;
  moduleType: "module" | "commonjs" | null;
  dependencies: string[];
  devDependencies: string[];
  workspaces: string[];
}

export interface DependencyEvidence {
  id: string;
  source: string;
  type: "dependency-declaration";
  section: "dependencies" | "devDependencies";
  dependency: string;
  versionConstraint: string | null;
}

export interface TechnologyIndicator {
  technology: string;
  category:
    | "frontend-framework"
    | "frontend-library"
    | "backend-framework"
    | "build-tool";
  scope: string;
  strength: "declared";
  evidence: DependencyEvidence;
}

const technologies: Record<
  string,
  { technology: string; category: TechnologyIndicator["category"] }
> = {
  react: { technology: "react", category: "frontend-library" },
  next: { technology: "nextjs", category: "frontend-framework" },
  vue: { technology: "vue", category: "frontend-framework" },
  "@angular/core": { technology: "angular", category: "frontend-framework" },
  svelte: { technology: "svelte", category: "frontend-framework" },
  express: { technology: "express", category: "backend-framework" },
  fastify: { technology: "fastify", category: "backend-framework" },
  "@nestjs/core": { technology: "nestjs", category: "backend-framework" },
  vite: { technology: "vite", category: "build-tool" },
  webpack: { technology: "webpack", category: "build-tool" },
};

const MAX_ITEMS = 512;
const packageName = /^(?:@[a-z\d][a-z\d._-]*\/)?[a-z\d][a-z\d._-]*$/iu;
const packageManager =
  /^(?:npm|pnpm|yarn|bun)@\d+\.\d+\.\d+(?:-[\da-z.-]+)?(?:\+sha(?:224|256|384|512)\.[a-f\d]+)?$/iu;
const versionToken =
  /^(?:[~^=]|<=?|>=?)?[vV]?(?:\d+|[xX*])(?:\.(?:\d+|[xX*])){0,2}(?:-[\da-z.-]+)?(?:\+[\da-z.-]+)?$/iu;
const rangeOperators = new Set([
  "-",
  "||",
  "~",
  "^",
  "<",
  ">",
  "<=",
  ">=",
  "=",
]);
const workspacePath = /^[\da-z._*?@/{}[\],!-]+$/iu;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeString(
  value: unknown,
  pattern: RegExp,
  limit: number,
): string | null {
  return typeof value === "string" &&
    value.length <= limit &&
    pattern.test(value)
    ? value
    : null;
}

function safeConstraint(value: string): string | null {
  if (value.length > 100 || !/^[\da-z.*^~<>=| +\-]+$/iu.test(value))
    return null;
  const tokens = value.trim().split(/ +/u);
  return tokens.some((token) => versionToken.test(token)) &&
    tokens.every(
      (token) => versionToken.test(token) || rangeOperators.has(token),
    )
    ? value
    : null;
}

export interface ManifestAnalysis {
  inventory: PackageInventory;
  technologies: TechnologyIndicator[];
  warnings: ("MANIFEST_FIELD_INVALID" | "MANIFEST_FIELD_LIMIT")[];
}

export function analyzeManifest(
  text: string,
  manifest: string,
): ManifestAnalysis | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;

  const slash = manifest.lastIndexOf("/");
  const scope = slash < 0 ? "." : manifest.slice(0, slash);
  const warnings = new Set<ManifestAnalysis["warnings"][number]>();
  const inventory: PackageInventory = {
    manifest,
    scope,
    name: safeString(value.name, packageName, 214),
    packageManager: safeString(value.packageManager, packageManager, 180),
    moduleType:
      value.type === "module" || value.type === "commonjs" ? value.type : null,
    dependencies: [],
    devDependencies: [],
    workspaces: [],
  };
  const indicators: TechnologyIndicator[] = [];
  if (
    (value.name !== undefined && inventory.name === null) ||
    (value.packageManager !== undefined && inventory.packageManager === null) ||
    (value.type !== undefined && inventory.moduleType === null)
  ) {
    warnings.add("MANIFEST_FIELD_INVALID");
  }
  for (const section of ["dependencies", "devDependencies"] as const) {
    const dependencies = value[section];
    if (dependencies === undefined) continue;
    if (!isObject(dependencies)) {
      warnings.add("MANIFEST_FIELD_INVALID");
      continue;
    }
    const names = Object.keys(dependencies).sort();
    if (names.length > MAX_ITEMS) warnings.add("MANIFEST_FIELD_LIMIT");
    for (const name of names.slice(0, MAX_ITEMS)) {
      const constraint = dependencies[name];
      if (
        !safeString(name, packageName, 214) ||
        typeof constraint !== "string" ||
        !constraint.trim()
      ) {
        warnings.add("MANIFEST_FIELD_INVALID");
        continue;
      }
      inventory[section].push(name);
      if (constraint.trimStart().startsWith("npm:")) continue;
      if (!Object.hasOwn(technologies, name)) continue;
      const technology = technologies[name];
      if (!technology) continue;
      indicators.push({
        ...technology,
        scope,
        strength: "declared",
        evidence: {
          id: `${manifest}:${section}:${name}`,
          source: manifest,
          type: "dependency-declaration",
          section,
          dependency: name,
          versionConstraint: safeConstraint(constraint),
        },
      });
    }
  }

  if (value.workspaces !== undefined) {
    const patterns: unknown = isObject(value.workspaces)
      ? value.workspaces.packages
      : value.workspaces;
    if (!Array.isArray(patterns)) warnings.add("MANIFEST_FIELD_INVALID");
    else {
      if (patterns.length > MAX_ITEMS) warnings.add("MANIFEST_FIELD_LIMIT");
      const workspaces = new Set<string>();
      for (const pattern of patterns.slice(0, MAX_ITEMS) as unknown[]) {
        const checked = safeString(pattern, workspacePath, 180);
        const relativePattern = checked?.replace(/^!/u, "");
        if (
          !checked ||
          !relativePattern ||
          relativePattern.startsWith("/") ||
          relativePattern.split("/").includes("..")
        ) {
          warnings.add("MANIFEST_FIELD_INVALID");
        } else workspaces.add(checked);
      }
      inventory.workspaces = [...workspaces];
    }
  }

  return { inventory, technologies: indicators, warnings: [...warnings] };
}
