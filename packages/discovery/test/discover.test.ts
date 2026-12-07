import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { discoverRepository } from "../src/index.js";

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(
    join(await fs.realpath(tmpdir()), "stacksentry-discovery-"),
  );
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

test("an empty repository completes and visits its root", async () => {
  const result = await discoverRepository(root);
  expect(result.status).toBe("completed");
  expect(result.files).toEqual([]);
  expect(result.statistics.directoriesVisited).toBe(1);
});

test("discards buffered entries when a directory is replaced at the same path", async () => {
  const repository = join(root, "repository");
  const child = join(repository, "child");
  const replacement = join(root, "replacement");
  await fs.mkdir(child, { recursive: true });
  await fs.mkdir(replacement);
  await fs.writeFile(join(replacement, "unexpected.ts"), "");
  const opendir = fs.opendir.bind(fs);
  vi.spyOn(fs, "opendir").mockImplementation(async (path, options) => {
    if (path === child) {
      await fs.rename(child, join(root, "previous"));
      await fs.rename(replacement, child);
    }
    return opendir(path, options);
  });
  const result = await discoverRepository(repository);
  expect(result.status).toBe("partial");
  expect(result.files).toEqual([]);
  expect(result.warnings).toEqual([{ code: "CHILD_UNREADABLE" }]);
});

test("a single file records its extension and byte size", async () => {
  await fs.writeFile(join(root, "source.ts"), "é");
  const result = await discoverRepository(root);
  expect(result.files).toEqual([
    { path: "source.ts", extension: ".ts", sizeBytes: 2 },
  ]);
});

test("nested files use forward slashes and stable ordering across repeated scans", async () => {
  await fs.mkdir(join(root, "sub", "nested"), { recursive: true });
  await fs.writeFile(join(root, "z.txt"), "");
  await fs.writeFile(join(root, "sub", "nested", "a.js"), "");
  await fs.writeFile(join(root, "A"), "");
  const result = await discoverRepository(root);
  expect(result.files.map(({ path, extension }) => [path, extension])).toEqual([
    ["A", ""],
    ["sub/nested/a.js", ".js"],
    ["z.txt", ".txt"],
  ]);
  expect(result.statistics.directoriesVisited).toBe(3);
  expect(await discoverRepository(join(root, "sub", ".."))).toEqual(result);
});

test("default directories and sensitive names are excluded without reporting their contents", async () => {
  for (const name of [".git", "node_modules", "DIST", "build", "coverage"]) {
    await fs.mkdir(join(root, name));
    await fs.writeFile(join(root, name, "ignored.ts"), "");
  }
  for (const name of [".env", ".Env.local", ".env.example", ".envrc"]) {
    await fs.writeFile(join(root, name), "fixture");
  }
  await fs.writeFile(join(root, "keep.ts"), "");
  const result = await discoverRepository(root);
  expect(result.status).toBe("completed");
  expect(result.files.map(({ path }) => path)).toEqual(["keep.ts"]);
  expect(result.statistics.ignored).toEqual({
    directories: 5,
    sensitiveFiles: 4,
    gitignore: 0,
    links: 0,
  });
  expect(result.warnings).toEqual([]);
});

test("blank, missing, and file roots return distinct fatal errors", async () => {
  const file = join(root, "file");
  await fs.writeFile(file, "");
  await expect(discoverRepository(" ")).rejects.toMatchObject({
    code: "INVALID_ROOT",
  });
  await expect(discoverRepository(join(root, "missing"))).rejects.toMatchObject(
    { code: "ROOT_NOT_FOUND" },
  );
  await expect(discoverRepository(file)).rejects.toMatchObject({
    code: "ROOT_NOT_DIRECTORY",
  });
  await expect(
    discoverRepository(root, { maxDepth: -1 }),
  ).rejects.toMatchObject({ code: "INVALID_OPTIONS" });
});

test("directory links cannot escape the root or serve as the root", async () => {
  const repository = join(root, "repository");
  const outside = join(root, "outside");
  await fs.mkdir(repository);
  await fs.mkdir(outside);
  await fs.writeFile(join(outside, "outside.txt"), "");
  const link = join(repository, "link");
  await fs.symlink(
    outside,
    link,
    process.platform === "win32" ? "junction" : "dir",
  );
  const result = await discoverRepository(repository);
  expect(result.files).toEqual([]);
  expect(result.statistics.ignored.links).toBe(1);
  expect(result.statistics.directoriesVisited).toBe(1);
  await expect(discoverRepository(link)).rejects.toMatchObject({
    code: "ROOT_LINK",
  });
});

test("the file limit marks truncation only when another eligible file exists", async () => {
  await fs.writeFile(join(root, "b"), "");
  expect((await discoverRepository(root, { maxFiles: 1 })).status).toBe(
    "completed",
  );
  await fs.writeFile(join(root, "a"), "");
  const result = await discoverRepository(root, { maxFiles: 1 });
  expect(result.status).toBe("partial");
  expect(result.files.map(({ path }) => path)).toEqual(["a"]);
  expect(result.warnings).toEqual([{ code: "FILE_LIMIT" }]);
});

test("a zero depth limit retains root files and marks skipped children", async () => {
  await fs.mkdir(join(root, "nested"));
  await fs.writeFile(join(root, "root.txt"), "");
  const result = await discoverRepository(root, { maxDepth: 0 });
  expect(result.status).toBe("partial");
  expect(result.files.map(({ path }) => path)).toEqual(["root.txt"]);
  expect(result.warnings).toEqual([{ code: "DEPTH_LIMIT" }]);
});

test("cancellation during a metadata operation preserves only previously accepted files", async () => {
  await fs.writeFile(join(root, "a.txt"), "");
  const cancelAt = join(root, "b.txt");
  await fs.writeFile(cancelAt, "");
  const controller = new AbortController();
  const lstat = fs.lstat.bind(fs);
  vi.spyOn(fs, "lstat").mockImplementation(async (path, options) => {
    if (path === cancelAt) controller.abort();
    return lstat(path, options);
  });
  const result = await discoverRepository(root, { signal: controller.signal });
  expect(result.status).toBe("cancelled");
  expect(result.files.map(({ path }) => path)).toEqual(["a.txt"]);
});

test("child read and metadata errors yield sanitized warnings, while a root read failure is fatal", async () => {
  const child = join(root, "child");
  const missing = join(root, "removed.txt");
  await fs.mkdir(child);
  await fs.writeFile(missing, "");
  await fs.writeFile(join(root, "keep"), "");
  const opendir = fs.opendir.bind(fs);
  const lstat = fs.lstat.bind(fs);
  const directorySpy = vi
    .spyOn(fs, "opendir")
    .mockImplementation(async (path, options) => {
      if (path === child)
        throw Object.assign(new Error("sensitive fixture path"), {
          code: "EACCES",
        });
      return opendir(path, options);
    });
  vi.spyOn(fs, "lstat").mockImplementation(async (path, options) => {
    if (path === missing)
      throw Object.assign(new Error("sensitive fixture path"), {
        code: "ENOENT",
      });
    return lstat(path, options);
  });
  const result = await discoverRepository(root);
  expect(result.status).toBe("partial");
  expect(result.files.map(({ path }) => path)).toEqual(["keep"]);
  expect(result.warnings).toEqual([
    { code: "ENTRY_UNAVAILABLE" },
    { code: "CHILD_UNREADABLE" },
  ]);
  directorySpy.mockRejectedValueOnce(new Error("root read failure"));
  await expect(discoverRepository(root)).rejects.toMatchObject({
    code: "ROOT_UNREADABLE",
  });
});
