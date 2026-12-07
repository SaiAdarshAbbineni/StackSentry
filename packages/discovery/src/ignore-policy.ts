const ignoredDirectories = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
]);

export function isIgnoredDirectory(name: string): boolean {
  return ignoredDirectories.has(name.toLowerCase());
}

export function isSensitiveName(name: string): boolean {
  const lowerName = name.toLowerCase();
  return (
    lowerName === ".env" ||
    lowerName === ".envrc" ||
    lowerName.startsWith(".env.")
  );
}
