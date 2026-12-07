import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import manifest from "../package.json" with { type: "json" };
import { runCli } from "../src/program.js";

async function invoke(...args: string[]) {
  return invokeWithSignal(args);
}

async function invokeWithSignal(args: string[], signal?: AbortSignal) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const exitCode = await runCli(
    args,
    manifest.version,
    {
      writeOut: (text) => stdout.push(text),
      writeErr: (text) => stderr.push(text),
    },
    signal,
  );
  return { exitCode, stdout: stdout.join(""), stderr: stderr.join("") };
}

test.each([[], ["--help"], ["help"]])(
  "top-level help succeeds for arguments %j",
  async (...args) => {
    const result = await invoke(...args);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Usage: stacksentry");
    expect(result.stdout).toContain("scan");
    expect(result.stderr).toBe("");
  },
);

test("version is read from the CLI package manifest", async () => {
  expect(await invoke("--version")).toEqual({
    exitCode: 0,
    stdout: manifest.version + "\n",
    stderr: "",
  });
});

test.each([
  ["scan", "--help"],
  ["help", "scan"],
])("scan help succeeds for arguments %j", async (...args) => {
  const result = await invoke(...args);
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain("Usage: stacksentry scan");
  expect(result.stdout).toContain("<repository-path>");
  expect(result.stderr).toBe("");
});

test.each([
  { args: ["unknown"], message: "unknown command" },
  { args: ["--unknown"], message: "unknown option" },
  { args: ["scan", ".", "--unknown"], message: "unknown option" },
  { args: ["scan"], message: "missing required argument" },
  { args: ["scan", ".", "extra"], message: "too many arguments" },
  { args: ["scan", "   "], message: "Repository path must not be blank" },
])(
  "invalid arguments $args report $message on stderr",
  async ({ args, message }) => {
    const result = await invoke(...args);
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(message);
  },
);

test("scan prints real fixture counts and reports missing roots as operational errors", async () => {
  const root = await mkdtemp(
    join(await realpath(tmpdir()), "stacksentry cli "),
  );
  try {
    await writeFile(join(root, "source.ts"), "");
    await writeFile(join(root, ".env"), "fixture");
    const result = await invoke("scan", root);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(
      "Status: completed\nFiles: 1\nDirectories visited: 1",
    );
    expect(result.stdout).toContain("Ignored entries: 1");
    expect(result.stderr).toBe("");
    const cancelled = await invokeWithSignal(
      ["scan", root],
      AbortSignal.abort(),
    );
    expect(cancelled.exitCode).toBe(1);
    expect(cancelled.stdout).toContain("Status: cancelled");
    expect(cancelled.stderr).toContain("was cancelled");
    const missing = await invoke("scan", join(root, "missing"));
    expect(missing.exitCode).toBe(1);
    expect(missing.stdout).toBe("");
    expect(missing.stderr).toContain("does not exist");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
