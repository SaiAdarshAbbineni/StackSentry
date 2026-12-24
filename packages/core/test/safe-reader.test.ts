import {
  link,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { readRepositoryText } from "../src/index.js";

test("safe reader enforces relative paths, regular files, a byte cap and cancellation", async () => {
  const root = await mkdtemp(
    join(await realpath(tmpdir()), "stacksentry-reader-"),
  );
  try {
    await writeFile(join(root, "text"), "é");
    await writeFile(join(root, "binary"), Buffer.from([0, 1, 255]));
    for (const path of [
      "../text",
      "a/../text",
      "/text",
      "C:/text",
      "C:text",
      "a\\text",
      "text:stream",
      ".env",
      "node_modules/text",
    ]) {
      expect(await readRepositoryText(root, path, 10)).toEqual({
        status: "invalid-path",
      });
    }
    expect(await readRepositoryText(root, "text", 2)).toEqual({
      status: "ok",
      text: "é",
    });
    expect(await readRepositoryText(root, "text", 1)).toEqual({
      status: "too-large",
    });
    expect(await readRepositoryText(root, "binary", 10)).toEqual({
      status: "binary",
    });
    expect(
      await readRepositoryText(root, "text", 10, AbortSignal.abort()),
    ).toEqual({ status: "cancelled" });
    expect(await readRepositoryText(root, "missing", 10)).toEqual({
      status: "unreadable",
    });
    const directory = join(root, "directory");
    await mkdir(directory);
    await writeFile(join(directory, "file"), "content");
    await symlink(
      directory,
      join(root, "link"),
      process.platform === "win32" ? "junction" : "dir",
    );
    expect(await readRepositoryText(root, "directory", 10)).toEqual({
      status: "unsupported",
    });
    expect(await readRepositoryText(root, "link/file", 10)).toEqual({
      status: "unsupported",
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("refuses a hard link to an outside file without capturing content", async () => {
  const parent = await mkdtemp(join(await realpath(tmpdir()), "ss-link-"));
  const root = join(parent, "project");
  try {
    await mkdir(root);
    await writeFile(join(parent, "outside"), "not project data");
    await link(join(parent, "outside"), join(root, "input.ts"));
    const captured: string[] = [];
    expect(
      await readRepositoryText(root, "input.ts", 256, undefined, (f) =>
        captured.push(f.path),
      ),
    ).toEqual({ status: "unsupported" });
    expect(captured).toEqual([]);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
