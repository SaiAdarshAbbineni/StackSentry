import { timingSafeEqual } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function within(parent: string, path: string): boolean {
  const difference = relative(parent, path);
  return (
    !isAbsolute(difference) &&
    difference !== ".." &&
    !difference.startsWith(".." + sep)
  );
}

export function localDirectory(path: string): string {
  if (!isAbsolute(path) || path.includes("\0") || /^[/\\]{2}/u.test(path)) {
    throw new ApiError(
      403,
      "PATH_DENIED",
      "Repository path is outside the configured local roots.",
    );
  }
  try {
    if (!lstatSync(path).isDirectory()) throw new Error("Invalid directory.");
    const canonical = realpathSync.native(path);
    if (relative(resolve(path), canonical) !== "")
      throw new Error("Path alias.");
    return canonical;
  } catch {
    throw new ApiError(
      403,
      "PATH_DENIED",
      "Repository directory could not be verified.",
    );
  }
}

export function checkToken(
  expected: Buffer,
  actual: string | undefined,
): boolean {
  if (!actual?.startsWith("Bearer ") || actual.length !== 71) return false;
  const supplied = Buffer.from(actual.slice(7));
  return (
    supplied.length === expected.length && timingSafeEqual(expected, supplied)
  );
}
