import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import manifest from "../package.json" with { type: "json" };

test("a fresh compiled bin entry reports help, version, and process failures", () => {
  const cliDirectory = fileURLToPath(new URL("../", import.meta.url));
  const compiler = fileURLToPath(
    new URL("../../../node_modules/typescript/bin/tsc", import.meta.url),
  );
  const temporaryDirectory = join(cliDirectory, "tmp");
  mkdirSync(temporaryDirectory, { recursive: true });
  const buildDirectory = mkdtempSync(join(temporaryDirectory, "executable-"));

  try {
    const repository = fileURLToPath(new URL("../../../", import.meta.url));
    copyFileSync(
      join(repository, "tsconfig.base.json"),
      join(buildDirectory, "tsconfig.base.json"),
    );
    const packages = [
      "packages/discovery",
      "packages/static-analysis",
      "packages/graph",
      "packages/diagnostics",
      "packages/core",
      "apps/cli",
    ];
    for (const packagePath of packages) {
      const destination = join(buildDirectory, packagePath);
      mkdirSync(destination, { recursive: true });
      for (const file of ["package.json", "tsconfig.json", "src"]) {
        cpSync(join(repository, packagePath, file), join(destination, file), {
          recursive: true,
        });
      }
    }
    const links = join(buildDirectory, "node_modules", "@stacksentry");
    mkdirSync(links, { recursive: true });
    for (const name of [
      "core",
      "discovery",
      "static-analysis",
      "graph",
      "diagnostics",
    ]) {
      symlinkSync(
        join(buildDirectory, "packages", name),
        join(links, name),
        "junction",
      );
    }
    for (const dependency of ["ignore", "yaml"])
      symlinkSync(
        join(repository, "packages", "core", "node_modules", dependency),
        join(buildDirectory, "node_modules", dependency),
        "junction",
      );
    const build = spawnSync(process.execPath, [compiler, "-b", ...packages], {
      cwd: buildDirectory,
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(
      build.status,
      `${build.error?.message ?? ""}\n${build.stdout}${build.stderr}`,
    ).toBe(0);
    const entry = join(buildDirectory, "apps", "cli", manifest.bin.stacksentry);
    expect(readFileSync(entry, "utf8")).toMatch(/^#!\/usr\/bin\/env node\r?\n/);

    const run = (...args: string[]) =>
      spawnSync(process.execPath, [entry, ...args], {
        encoding: "utf8",
        timeout: 5_000,
      });

    const help = run("--help");
    expect(help).toMatchObject({ status: 0, stderr: "" });
    expect(help.stdout).toContain("Usage: stacksentry");
    expect(run("--version")).toMatchObject({
      status: 0,
      stdout: manifest.version + "\n",
      stderr: "",
    });
    const missingPath = run("scan");
    expect(missingPath).toMatchObject({ status: 2, stdout: "" });
    expect(missingPath.stderr).toContain("missing required argument");

    const fixture = join(buildDirectory, "path with spaces");
    mkdirSync(fixture);
    writeFileSync(join(fixture, "source.ts"), "");
    const scan = run("scan", fixture);
    expect(scan).toMatchObject({ status: 0, stderr: "" });
    expect(scan.stdout).toContain("Status: completed\nFiles: 1");
    const pipeline = run("scan", fixture, "--format", "json");
    expect(pipeline).toMatchObject({ status: 0, stderr: "" });
    const report: unknown = JSON.parse(pipeline.stdout);
    expect(report).toMatchObject({
      schemaVersion: 1,
      status: "completed",
      profile: { status: "completed" },
      graph: { schemaVersion: 1 },
      staticAnalysis: { statistics: { parsed: 1 } },
      diagnostics: { findings: [] },
    });
    for (const [name, key] of [
      ["graph", "graph"],
      ["diagnose", "diagnostics"],
    ] as const) {
      const command = run(name, fixture, "--format", "json");
      expect(command).toMatchObject({ status: 0, stderr: "" });
      const payload: unknown = JSON.parse(command.stdout);
      expect(payload).toHaveProperty(key);
    }
    writeFileSync(
      join(fixture, "package.json"),
      '{"dependencies":{"react":"^19.0.0"}}',
    );
    const json = run("scan", fixture, "--json");
    expect(json).toMatchObject({ status: 0, stderr: "" });
    const profile: unknown = JSON.parse(json.stdout);
    expect(profile).toMatchObject({
      schemaVersion: 1,
      status: "completed",
      discoveryStatus: "completed",
      technologies: [
        { technology: "react", evidence: { source: "package.json" } },
      ],
    });
    writeFileSync(join(fixture, "package.json"), "{ broken");
    const partial = run("scan", fixture, "--json");
    expect(partial.status).toBe(1);
    expect(partial.stderr).toContain("was partial");
    const partialProfile: unknown = JSON.parse(partial.stdout);
    expect(partialProfile).toMatchObject({
      status: "partial",
      discoveryStatus: "completed",
      warnings: [{ code: "MANIFEST_INVALID" }],
    });
    const failed = run("scan", join(fixture, "missing"));
    expect(failed).toMatchObject({ status: 1, stdout: "" });
    expect(failed.stderr).toContain("does not exist");
  } finally {
    rmSync(buildDirectory, { recursive: true, force: true });
  }
}, 90_000);
