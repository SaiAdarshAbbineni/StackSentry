import {
  mkdtemp,
  mkdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { profileRepository } from "../src/index.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(await realpath(tmpdir()), "stacksentry-profile-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function put(path: string, text = "") {
  const destination = join(root, ...path.split("/"));
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, text);
}

test("nested ignore rules override parent rules while preserving scope and mandatory exclusions", async () => {
  await put(
    ".gitignore",
    "# comment\n\n*.log\n!visible.log\n/root-only.txt\nclosed/\n!closed/file.ts\n!node_modules/\n!.env\narea/*\n!area/.gitignore\n",
  );
  await put("area/.gitignore", "!reopened/\n!keep.log\n/local.tmp\n");
  for (const path of [
    "visible.log",
    "hidden.log",
    "root-only.txt",
    "elsewhere/root-only.txt",
    "closed/file.ts",
    "node_modules/pkg.js",
    ".env",
    "area/reopened/source.ts",
    "area/keep.log",
    "area/omit.txt",
    "area/local.tmp",
    "area/reopened/local.tmp",
    "outside/local.tmp",
  ])
    await put(path);
  const profile = await profileRepository(root);
  expect(profile.status).toBe("completed");
  expect(profile.files.map(({ path }) => path)).toEqual([
    ".gitignore",
    "area/.gitignore",
    "area/keep.log",
    "area/reopened/local.tmp",
    "area/reopened/source.ts",
    "elsewhere/root-only.txt",
    "outside/local.tmp",
    "visible.log",
  ]);
  expect(profile.statistics.ignored).toEqual({
    directories: 1,
    sensitiveFiles: 1,
    links: 0,
    gitignore: 5,
  });
  expect(await profileRepository(root)).toEqual(profile);
});

test("nested ignore scopes escape literal metacharacters and preserve basename patterns", async () => {
  await put("group[1]/.gitignore", "*.log\n\\#literal\n!/keep.log\nskip/ \n");
  for (const name of [
    "group[1]/nested/hidden.log",
    "group[1]/nested/#literal",
    "group[1]/nested/skip/file",
    "group[1]/keep.log",
    "group1/keep.log",
  ])
    await put(name);
  const result = await profileRepository(root);
  expect(result.files.map(({ path }) => path)).toEqual([
    "group1/keep.log",
    "group[1]/.gitignore",
    "group[1]/keep.log",
  ]);
});

test("malformed and oversized ignore files produce partial inventories without leaking input", async () => {
  await put(".gitignore", "*\n!\n");
  await put("nested/.gitignore", "x".repeat(65_537));
  await put("nested/keep.ts");
  const result = await profileRepository(root);
  expect(result.status).toBe("partial");
  expect(result.discoveryStatus).toBe("partial");
  expect(result.files.some(({ path }) => path === "nested/keep.ts")).toBe(true);
  expect(result.warnings).toEqual([
    { code: "IGNORE_INVALID" },
    { code: "IGNORE_LIMIT" },
  ]);
});

test("a .gitignore junction is rejected without loading target data", async () => {
  await mkdir(join(root, "other"));
  await symlink(
    join(root, "other"),
    join(root, ".gitignore"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await put("keep.ts");
  const result = await profileRepository(root);
  expect(result.warnings).toEqual([{ code: "IGNORE_UNREADABLE" }]);
  expect(result.statistics.ignored.links).toBe(1);
});

test("classifies declarations, tests, configuration, syntax and unknown files from filenames", async () => {
  const fixtures = [
    ["src/entry.MTS", "source", "typescript"],
    ["src/types.d.cts", "source", "typescript"],
    ["__tests__/widget.TSX", "test", "tsx"],
    ["helper.spec.cjs", "test", "javascript"],
    ["vite.config.ts", "configuration", "typescript"],
    ["schema.JSON", "configuration", "json"],
    ["settings.yml", "configuration", "yaml"],
    ["main.HTML", "asset", "html"],
    ["style.CSS", "asset", "css"],
    ["Dockerfile", "configuration", "dockerfile"],
    ["readme.MD", "documentation", "markdown"],
    ["LICENSE", "documentation", null],
    ["pnpm-lock.yaml", "lockfile", "yaml"],
    ["opaque", "unknown", null],
  ] as const;
  for (const [name] of fixtures) await put(name, "é");
  const result = await profileRepository(root);
  for (const [path, category, syntax] of fixtures) {
    expect(result.files.find((file) => file.path === path)).toMatchObject({
      category,
      syntax,
      sizeBytes: 2,
      method: "filename-extension",
    });
  }
  expect(
    result.files.find(({ path }) => path === "src/types.d.cts")?.isDeclaration,
  ).toBe(true);
  expect(
    result.languages.find(({ syntax }) => syntax === "typescript"),
  ).toEqual({
    syntax: "typescript",
    files: 3,
    sizeBytes: 6,
    method: "filename-extension",
  });
});

test("profiles monorepo manifests and detects only supported dependency declarations", async () => {
  await put(
    "package.json",
    JSON.stringify({
      name: "@demo/root",
      packageManager: "pnpm@12.26.0",
      type: "module",
      workspaces: ["apps/*"],
      scripts: { express: "secret script" },
      registry: "https://secret-token@example.test",
      dependencies: {
        react: "^19.0.0",
        next: "^16.0.0",
        "react-helper": "1.0.0",
      },
      devDependencies: {
        vite: "8.0.0",
        constructor: "1.0.0",
        svelte: "npm:some-other-package@1.0.0",
      },
    }),
  );
  await put(
    "apps/web/package.json",
    JSON.stringify({
      name: "web",
      dependencies: { "@angular/core": "21.0.0", express: "4.0.0" },
      devDependencies: { webpack: "^5.0.0" },
    }),
  );
  await put("apps/broken/package.json", "{ bad");
  const profile = await profileRepository(root);
  expect(profile.discoveryStatus).toBe("completed");
  expect(profile.status).toBe("partial");
  expect(profile.packages.map(({ name }) => name)).toEqual([
    "web",
    "@demo/root",
  ]);
  expect(profile.workspaces).toEqual([
    { manifest: "package.json", patterns: ["apps/*"] },
  ]);
  expect(profile.technologies.map(({ technology }) => technology)).toEqual([
    "angular",
    "express",
    "webpack",
    "nextjs",
    "react",
    "vite",
  ]);
  expect(
    profile.technologies.find(({ technology }) => technology === "react"),
  ).toMatchObject({
    category: "frontend-library",
    scope: ".",
    strength: "declared",
    evidence: {
      source: "package.json",
      dependency: "react",
      section: "dependencies",
      versionConstraint: "^19.0.0",
    },
  });
  expect(profile.warnings).toEqual([{ code: "MANIFEST_INVALID" }]);
  expect(JSON.stringify(profile)).not.toMatch(
    /secret-token|secret script|registry/,
  );
});

test("non-object dependency fields and oversized manifests yield sanitized warnings", async () => {
  await put(
    "package.json",
    JSON.stringify({
      dependencies: ["react"],
      name: "app",
      workspaces: { packages: ["../escape"] },
    }),
  );
  await put("large/package.json", " ".repeat(256 * 1024 + 1));
  const result = await profileRepository(root);
  expect(result.technologies).toEqual([]);
  expect(result.warnings).toEqual([
    { code: "MANIFEST_TOO_LARGE" },
    { code: "MANIFEST_FIELD_INVALID" },
  ]);
  expect(result.status).toBe("partial");
});

test("remote dependency locators are omitted from technology evidence", async () => {
  await put(
    "package.json",
    JSON.stringify({
      dependencies: {
        fastify: "https://fixture:private-token@example.test/archive",
      },
    }),
  );
  const profile = await profileRepository(root);
  expect(profile.evidence).toMatchObject([
    { dependency: "fastify", versionConstraint: null },
  ]);
  expect(JSON.stringify(profile)).not.toMatch(/private-token|example\.test/u);
});

test("partial discovery retains available package evidence and cancellation prevents reads", async () => {
  await put("package.json", '{ "dependencies": { "fastify": "^5" } }');
  await put("z.ts");
  const partial = await profileRepository(root, { maxFiles: 1 });
  expect(partial).toMatchObject({
    status: "partial",
    discoveryStatus: "partial",
    technologies: [{ technology: "fastify" }],
  });
  const cancelled = await profileRepository(root, {
    signal: AbortSignal.abort(),
  });
  expect(cancelled).toMatchObject({
    status: "cancelled",
    discoveryStatus: "cancelled",
    packages: [],
    technologies: [],
  });
});
