import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { workspaceName } from "@stacksentry/core";
import { workspaceDependency } from "../src/index.js";

test("CLI exposes the workspace name supplied by core", () => {
  expect(workspaceDependency).toBe(workspaceName);
});

test("Node resolves the CLI's core dependency to the public JavaScript export", () => {
  const cliDirectory = fileURLToPath(new URL("../", import.meta.url));
  const coreDirectory = fileURLToPath(
    new URL("../../../packages/core/", import.meta.url),
  );

  const resolvedUrl = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      'console.log(import.meta.resolve("@stacksentry/core"))',
    ],
    { cwd: cliDirectory, encoding: "utf8" },
  ).trim();

  const entry = fileURLToPath(resolvedUrl);
  expect(basename(entry)).toBe("index.js");
  expect(basename(dirname(entry))).toBe("dist");
  expect(realpathSync(dirname(dirname(entry)))).toBe(
    realpathSync(coreDirectory),
  );
});
