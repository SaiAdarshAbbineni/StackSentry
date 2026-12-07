import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { analyzeRepositoryProfile, profileRepository } from "../src/index.js";

test("core uses the bounded reader on a profiled inventory without executing source", async () => {
  const root = await mkdtemp(
    join(await realpath(tmpdir()), "stacksentry-static-"),
  );
  try {
    await writeFile(join(root, ".gitignore"), "ignored.ts\n");
    await writeFile(join(root, "ignored.ts"), "export const ignored = 1;");
    await writeFile(join(root, "target.ts"), "export const target = 1;");
    await writeFile(
      join(root, "main.ts"),
      'import { target } from "./target.js"; import "./dist/generated.js"; import "./ignored.js"; throw new Error("This code must never execute");',
    );
    const profile = await profileRepository(root);
    const result = await analyzeRepositoryProfile(profile);
    expect(result.modules.map(({ path }) => path)).toEqual([
      "main.ts",
      "target.ts",
    ]);
    expect(result.modules[0]?.imports[0]?.resolution).toEqual({
      status: "RESOLVED",
      target: "target.ts",
      method: "relative",
    });
    expect(result.modules[0]?.imports[1]?.resolution.status).toBe(
      "UNSUPPORTED",
    );
    expect(result.modules[0]?.imports[2]?.resolution.status).toBe(
      "UNSUPPORTED",
    );
    await rm(join(root, ".gitignore"));
    const unfiltered = await analyzeRepositoryProfile(
      await profileRepository(root),
    );
    expect(
      unfiltered.modules.find(({ path }) => path === "main.ts")?.imports[1]
        ?.resolution.status,
    ).toBe("UNSUPPORTED");
    expect(
      (await analyzeRepositoryProfile(profile, AbortSignal.abort())).status,
    ).toBe("cancelled");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
