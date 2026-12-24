import { expect, test } from "vitest";
import { analyzeSources } from "../src/index.js";
import type { StaticAnalysisInput } from "../src/index.js";

function fixture(
  sources: Record<string, string>,
  overrides: Partial<StaticAnalysisInput> = {},
) {
  return analyzeSources({
    files: Object.keys(sources),
    inventory: Object.keys(sources),
    packages: [
      {
        scope: ".",
        name: "app",
        dependencies: ["express", "axios"],
        devDependencies: [],
      },
    ],
    inventoryStatus: "completed",
    read: (path, maxBytes) => {
      const text = sources[path];
      return Promise.resolve(
        text === undefined
          ? { status: "unreadable" }
          : Buffer.byteLength(text) > maxBytes
            ? { status: "too-large" }
            : { status: "ok", text },
      );
    },
    ...overrides,
  });
}

test("distinguishes literal, named constant, conditional and unresolved Express listeners", async () => {
  const app = 'import express from "express"; const app = express();';
  const result = await fixture({
    "literal.ts": app + '\napp.listen(8080, "127.0.0.1");',
    "constant.ts": app + '\nconst PORT = 8080; app.listen(PORT, "0.0.0.0");',
    "conditional.ts":
      app + "\nif (enabled) app.listen(8080); app.listen(9000);",
    "dynamic.ts": app + "\napp.listen(Number(process.env.PORT));",
    "shadowed.ts":
      app +
      "\nconst PORT = 8080; function run(PORT: number) { app.listen(PORT); }",
    "other.ts":
      "function listen(port: number) {} listen(8080); other.listen(8080);",
  });
  const configuration = (path: string) =>
    result.modules.find((module) => module.path === path)?.configuration;
  expect(configuration("literal.ts")).toEqual([
    expect.objectContaining({
      kind: "listen-port",
      port: 8080,
      host: "loopback",
    }),
  ]);
  expect(configuration("constant.ts")).toEqual([
    expect.objectContaining({
      kind: "listen-port",
      port: 8080,
      host: "all-interfaces",
    }),
  ]);
  expect(configuration("constant.ts")?.[0]).toHaveProperty(
    "constant.start.line",
    2,
  );
  expect(configuration("conditional.ts")).toEqual([
    expect.objectContaining({
      kind: "listen-port",
      port: 8080,
      conditional: true,
    }),
    expect.objectContaining({ kind: "listen-port", port: 9000 }),
  ]);
  expect(configuration("dynamic.ts")).toContainEqual(
    expect.objectContaining({ kind: "listen-unresolved", variable: "PORT" }),
  );
  expect(configuration("shadowed.ts")).toEqual([
    expect.objectContaining({ kind: "listen-unresolved" }),
  ]);
  expect(configuration("other.ts")).toEqual([]);
});

test("extracts bindings, type-only edges, exports and source locations across supported syntax", async () => {
  const sources = {
    "entry.ts": [
      'import primary, { type Shape, value as renamed } from "./module.js";',
      'import * as more from "./module.js";',
      'import type { Shape as Other } from "./module.js";',
      'import "./side.cjs";',
      'export { value as example } from "./module.js";',
      "export default class App { run() {} }",
      'void import("./module.js");',
      "void import(dynamic);",
    ].join("\n"),
    "module.ts": "export interface Shape {}; export const value = 1;",
    "side.cjs": 'const fs = require("node:fs"); exports.result = fs;',
    "view.jsx": "export function View() { return <div/>; }",
    "widget.tsx": "export const Widget = () => <span/>;",
    "types.d.mts": "export type Token = string;",
    "external.mjs": 'import "express"; export const ok = true;',
  };
  const result = await fixture(sources);
  expect(result.status).toBe("completed");
  expect(result.modules).toHaveLength(7);
  const entry = result.modules.find(({ path }) => path === "entry.ts");
  expect(
    entry?.imports.map(({ kind, typeOnly, resolution }) => [
      kind,
      typeOnly,
      resolution.status,
    ]),
  ).toEqual([
    ["static", false, "RESOLVED"],
    ["static", false, "RESOLVED"],
    ["static", true, "RESOLVED"],
    ["static", false, "RESOLVED"],
    ["re-export", false, "RESOLVED"],
    ["dynamic", false, "RESOLVED"],
    ["dynamic", false, "UNSUPPORTED"],
  ]);
  expect(entry?.imports[0]).toMatchObject({
    bindings: [
      { imported: "default", local: "primary", typeOnly: false },
      { imported: "Shape", local: "Shape", typeOnly: true },
      { imported: "value", local: "renamed", typeOnly: false },
    ],
    evidence: {
      file: "entry.ts",
      start: { line: 1, column: 1 },
      method: "typescript-ast",
    },
  });
  expect(entry?.declarations.map(({ name, kind }) => [name, kind])).toEqual([
    ["App", "class"],
    ["run", "method"],
  ]);
  expect(result.modules.find(({ path }) => path === "side.cjs")).toMatchObject({
    imports: [{ kind: "require", resolution: { status: "BUILTIN" } }],
    exports: [{ name: "result", kind: "commonjs" }],
  });
  expect(
    result.modules.find(({ path }) => path === "types.d.mts")?.declarationFile,
  ).toBe(true);
  expect(
    result.modules.find(({ path }) => path === "external.mjs")?.imports[0]
      ?.resolution.status,
  ).toBe("EXTERNAL");
  expect(
    await fixture(sources, { files: Object.keys(sources).reverse() }),
  ).toEqual(result);
});

test("separates missing, ambiguous, aliased, workspace and unsupported references", async () => {
  const sources = {
    "src/main.ts": [
      'import "./missing";',
      'import "./same";',
      'import "./folder";',
      'import "@lib/x";',
      'import "@workspace/shared";',
      'import "#custom";',
      'import "../../outside";',
    ].join("\n"),
    "src/same.ts": "",
    "src/same.js": "",
    "src/folder/index.ts": "",
    "lib/x.ts": "",
    "tsconfig.json":
      '{ // comment\n "compilerOptions": { "paths": { "@lib/*": ["./lib/*"] } } }',
  };
  const packages = [
    {
      scope: "packages/shared",
      name: "@workspace/shared",
      dependencies: [],
      devDependencies: [],
    },
  ];
  const result = await fixture(sources, { packages });
  expect(
    result.modules
      .find(({ path }) => path === "src/main.ts")
      ?.imports.map(({ resolution }) => resolution),
  ).toEqual([
    { status: "UNRESOLVED" },
    { status: "AMBIGUOUS", candidates: ["src/same.js", "src/same.ts"] },
    { status: "RESOLVED", target: "src/folder/index.ts", method: "relative" },
    { status: "RESOLVED", target: "lib/x.ts", method: "alias" },
    {
      status: "RESOLVED",
      scope: "packages/shared",
      method: "workspace-package",
    },
    { status: "UNSUPPORTED" },
    { status: "UNSUPPORTED" },
  ]);
  const partial = await fixture(sources, {
    inventoryStatus: "partial",
    packages,
  });
  expect(
    partial.modules.find(({ path }) => path === "src/main.ts")?.imports[0]
      ?.resolution.status,
  ).toBe("UNSUPPORTED");
});

test("records Express routes and mounts and avoids shadowed bindings and unsafe URLs", async () => {
  const result = await fixture({
    "server.ts": [
      'import express, { Router as makeRouter } from "express";',
      "const app = express(); const router = makeRouter();",
      'app.get("/users", handler); router.post("/profile", handler);',
      'app.use("/api", router); app.listen(3000); const secret = process.env.API_TOKEN;',
      'const fake = other(); fake.get("/fake", handler);',
      "function shadow(app: unknown) { return app; }",
    ].join("\n"),
    "client.tsx": [
      'import axios from "axios";',
      'fetch("/api/users", { method: "POST" });',
      'axios.get("https://example.test/users");',
      'axios.get("https://u:p@example.test/secret?token=x");',
      'axios.create({ baseURL: "https://example.test/api" });',
      "fetch(dynamic);",
    ].join("\n"),
  });
  const server = result.modules.find(({ path }) => path === "server.ts");
  expect(
    server?.server.map(({ kind, binding, path }) => [kind, binding, path]),
  ).toEqual([
    ["router", "router", undefined],
    ["route", "router", "/profile"],
  ]);
  expect(server?.configuration).toMatchObject([
    { kind: "environment", name: "API_TOKEN" },
  ]);
  const client = result.modules.find(({ path }) => path === "client.tsx");
  expect(client?.clients).toMatchObject([
    { client: "fetch", method: "POST", path: "/api/users", origin: null },
    {
      client: "axios",
      method: "GET",
      path: "/users",
      origin: "https://example.test",
    },
  ]);
  expect(client?.configuration).toMatchObject([
    { kind: "base-url", origin: "https://example.test" },
  ]);
  const mounted = await fixture({
    "server.js":
      'const express = require("express"); const app = express(); const router = express.Router(); router.get("/users", handler); app.use("/api", router); app.listen(3000);',
  });
  expect(mounted.modules[0]?.server.map(({ kind }) => kind)).toEqual([
    "application",
    "router",
    "route",
    "mount",
  ]);
  expect(mounted.modules[0]?.configuration).toMatchObject([
    { kind: "listen-port", port: 3000 },
  ]);
});

test("syntax errors, oversize files, cancellation and unsafe candidates do not produce false evidence", async () => {
  const result = await fixture({
    "../outside.ts": "export const outside = 0;",
    "broken.ts": "export const value = ",
    "large.ts": " ".repeat(512 * 1024 + 1),
    "ok.cts": "export const value = 1;",
  });
  expect(result).toMatchObject({
    status: "partial",
    modules: [{ path: "ok.cts" }],
    warnings: [
      { file: "broken.ts", code: "SOURCE_SYNTAX" },
      { file: "large.ts", code: "SOURCE_LIMIT" },
    ],
  });
  expect(
    (await fixture({ "read.ts": "" }, { signal: AbortSignal.abort() })).status,
  ).toBe("cancelled");
});

test("inventory-only configuration rejects cycles, escapes and executable settings", async () => {
  for (const parent of [
    "../outside",
    "./tsconfig",
    "plugin",
    "./node_modules/plugin/config",
  ]) {
    const reads: string[] = [];
    const sources: Record<string, string> = {
      "tsconfig.json": JSON.stringify({ extends: parent }),
      "a.ts": 'import "@alias/foo";',
      "node_modules/plugin/config.json": "{}",
    };
    const report = await fixture(sources, {
      read: (p) => {
        reads.push(p);
        return Promise.resolve({ status: "ok", text: sources[p] ?? "" });
      },
    });
    expect(reads).toEqual(["tsconfig.json", "a.ts"]);
    expect(report.status).toBe("partial");
    expect(report.modules[0]?.imports[0]?.resolution.status).toBe(
      "UNSUPPORTED",
    );
  }
});
test("nested projects resolve the same alias against different local settings", async () => {
  const report = await fixture({
    "tsconfig.json": '{"compilerOptions":{"paths":{"#x":["./a"]}}}',
    "nested/tsconfig.json": '{"compilerOptions":{"paths":{"#x":["./b"]}}}',
    "root.ts": 'import "#x"',
    "nested/use.ts": 'import "#x"',
    "a.ts": "",
    "nested/b.ts": "",
  });
  expect(
    report.modules.flatMap((m) => m.imports.map((i) => i.resolution)),
  ).toEqual([
    { method: "alias", status: "RESOLVED", target: "nested/b.ts" },
    { method: "alias", status: "RESOLVED", target: "a.ts" },
  ]);
});
