import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
} from "node:fs";
import { homedir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { StorageError } from "./types.js";

export function defaultDatabasePath(): string {
  const home = homedir();
  const fallback =
    process.platform === "win32"
      ? join(home, "AppData", "Local")
      : process.platform === "darwin"
        ? join(home, "Library", "Application Support")
        : join(home, ".local", "share");
  const configured =
    process.platform === "win32"
      ? process.env.LOCALAPPDATA
      : process.platform === "darwin"
        ? undefined
        : process.env.XDG_DATA_HOME;
  return join(
    configured && isAbsolute(configured) ? configured : fallback,
    "StackSentry",
    "history.sqlite",
  );
}

export function prepareLocation(location: string): string {
  if (location === ":memory:") return location;
  if (!location.trim() || location.includes("\0"))
    throw new StorageError("INVALID", "Invalid database location.");
  const absolute = resolve(location);
  mkdirSync(dirname(absolute), { recursive: true, mode: 0o700 });
  const canonical = join(realpathSync(dirname(absolute)), basename(absolute));
  const existing = lstatSync(canonical, { throwIfNoEntry: false });
  if (existing && (!existing.isFile() || existing.isSymbolicLink())) {
    throw new StorageError(
      "INVALID",
      "Database location must be a regular file.",
    );
  }
  if (!existing) closeSync(openSync(canonical, "wx", 0o600));
  return canonical;
}

export function repositoryRoot(
  root: string,
  database: string,
): { root: string; key: string } {
  if (!isAbsolute(root) || root.includes("\0") || /^[/\\]{2}/u.test(root)) {
    throw new StorageError(
      "INVALID",
      "Repository registration requires an absolute local directory.",
    );
  }
  let canonical: string;
  try {
    if (!lstatSync(root).isDirectory()) throw new Error("Not a directory.");
    canonical = realpathSync.native(root);
  } catch {
    throw new StorageError(
      "INVALID",
      "Repository directory could not be verified.",
    );
  }
  if (relative(resolve(root), canonical) !== "")
    throw new StorageError(
      "INVALID",
      "Repository path resolves through an alias.",
    );
  const boundary = relative(canonical, database);
  if (
    database !== ":memory:" &&
    !isAbsolute(boundary) &&
    boundary !== ".." &&
    !boundary.startsWith(".." + sep)
  ) {
    throw new StorageError(
      "INVALID",
      "The database must be outside the registered repository.",
    );
  }
  return {
    root: canonical,
    key: process.platform === "win32" ? canonical.toLowerCase() : canonical,
  };
}
