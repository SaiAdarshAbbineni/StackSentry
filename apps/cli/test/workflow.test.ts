import { test, expect } from "vitest";
import { runCli } from "../src/program.js";
import { changes, revision } from "../src/git.js";
test("Git parser enforces NUL framing, limits and both rename paths", () => {
  expect(changes(Buffer.from("R100\0old.ts\0new.ts\0"), true)).toMatchObject([
    { file: "new.ts", previous: "old.ts" },
  ]);
  for (const bad of [
    "R100\0../x\0file\0",
    "A\0/x\0",
    "M\0file",
    "D\0file\0".repeat(2001),
  ])
    expect(() => changes(Buffer.from(bad), true)).toThrow();
  for (const arg of ["--help", "@{1}", "HEAD~", "main;echo", "HEAD\n"])
    expect(revision.test(arg)).toBe(false);
});
test("workflow usage, cancellation and quiet output stay separate", async () => {
  let stdout = "",
    stderr = "";
  const io = {
    writeOut(s: string) {
      stdout += s;
    },
    writeErr(s: string) {
      stderr += s;
    },
  };
  expect(await runCli(["diff", ".", "--base", "bad"], "1", io)).toBe(2);
  expect(
    await runCli(["export", ".", "--quiet"], "1", io, AbortSignal.abort()),
  ).toBe(1);
  expect(stdout).toBe("");
  expect(stderr).toContain("Cancelled");
});
