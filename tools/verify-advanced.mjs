import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
  rename,
  unlink,
} from "node:fs/promises";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import {
  scanRepository,
  ExtractionCache,
} from "../packages/core/dist/index.js";
import {
  prepareInvestigation,
  investigate,
  createHttpProvider,
} from "../packages/investigation/dist/index.js";
import { ArchitectureGraph } from "../packages/graph/dist/index.js";
import { projectScan } from "../packages/jobs/dist/projection.js";
const root = await mkdtemp(join(await realpath(tmpdir()), "ss-oracle-"));
const files = {
  "package.json": JSON.stringify({
    name: "root",
    workspaces: ["packages/*"],
    dependencies: { "@demo/lib": "*", mongoose: "*", express: "*", axios: "*" },
  }),
  "packages/lib/package.json": JSON.stringify({
    name: "@demo/lib",
    exports: {
      ".": "./main.js",
      "./sub": { import: "./modern.js", require: "./legacy.cjs" },
    },
  }),
  "packages/lib/main.ts": "export class Widget{}",
  "packages/lib/modern.ts": "export const mode=1",
  "packages/lib/legacy.cts": "module.exports=1",
  "tsconfig.json": JSON.stringify({
    compilerOptions: { baseUrl: "src", paths: { "@shared/*": ["shared/*"] } },
  }),
  "src/tsconfig.json": JSON.stringify({ extends: "../tsconfig.json" }),
  "src/shared/a.ts":
    "export default function auth(){};export interface User{};export function check(){}",
  "src/index.ts":
    'export {default as authenticate} from "./shared/a.js";export * from "./shared/a.js";',
  "src/ring.ts": 'export * from "./cycle.js";',
  "src/cycle.ts": 'export * from "./ring.js";',
  "src/dual.ts": "",
  "src/dual.js": "",
  "src/start.ts":
    'import {authenticate as run,type User} from "./index.js";run();import * as security from "@shared/a";security.check();import "shared/a";import "@demo/lib";import "@demo/lib/sub";require("@demo/lib/sub");import("./shared/a.js");import(name);import "./dual";import "./missing";import {nope} from "./cycle";import "@demo/lib/private";',
  "server.ts":
    'import express from "express";const app=express(),r=express.Router(),users=express.Router();app.use("/api",r);r.use("/v1",users);users.get("/users/:id",handler);app.listen(3022);',
  "client.ts":
    'import axios from "axios";const api=axios.create({baseURL:"http://localhost:3022/api/v1"});api.post("/users/42");fetch("/local");',
  "env.ts": "const endpoint=process.env.PUBLIC_URL;",
  "data.ts":
    'import mongoose from "mongoose";const schema=new mongoose.Schema({owner:{type:String,ref:"Team"}});const User=mongoose.model("User",schema);User.findOne({});',
  "dynamic.ts":
    'import express from "express";const app=express();app.get(variable,handler);app.listen(3023);fetch("http://localhost:3023/unknown");',
};
async function put(path, value) {
  const name = join(root, path);
  await mkdir(dirname(name), { recursive: true });
  await writeFile(name, value);
}
try {
  for (const [p, v] of Object.entries(files)) await put(p, v);
  const cache = new ExtractionCache();
  const scan = () => scanRepository(root, { extractionCache: cache });
  const report = await scan();
  const mods = report.staticAnalysis.modules,
    start = mods.find((m) => m.path === "src/start.ts");
  const facts = report.system?.advanced?.rows ?? [];
  const results = {};
  function score(group, expected, observed) {
    const wanted = new Set(expected),
      got = new Set(observed);
    const tp = [...wanted].filter((x) => got.has(x)).length,
      fp = got.size - tp,
      fn = wanted.size - tp;
    results[group] = {
      tp,
      fp,
      fn,
      precision: got.size ? tp / got.size : null,
      recall: tp / wanted.size,
    };
    if (fp || fn)
      console.log(group, {
        missing: [...wanted].filter((x) => !got.has(x)),
        unexpected: [...got].filter((x) => !wanted.has(x)),
      });
  }
  const imports = start.imports.map((i) => i.resolution);
  score(
    "modules",
    [
      "src/index.ts",
      "src/shared/a.ts",
      "src/shared/a.ts",
      "packages/lib/main.ts",
      "packages/lib/modern.ts",
      "packages/lib/legacy.cts",
      "src/shared/a.ts",
      null,
      null,
      "UNRESOLVED",
      "src/cycle.ts",
      null,
    ].flatMap((x, i) => (x ? [i + ":" + x] : [])),
    imports.flatMap((r, i) =>
      r.target || r.status === "UNRESOLVED"
        ? [i + ":" + (r.target ?? r.status)]
        : [],
    ),
  );
  const pick = (kind) =>
    facts
      .filter((r) => r.kind === kind && r.state === "RESOLVED")
      .map((r) => r.target);
  score(
    "symbols",
    [
      "src/shared/a.ts#default",
      "src/shared/a.ts#User",
      "src/shared/a.ts#check",
    ],
    pick("symbol"),
  );
  score("api", ["GET /api/v1/users/:id"], pick("endpoint"));
  score("database", ["User", "User -> Team", "User.findOne"], pick("database"));
  score(
    "configuration",
    ["PUBLIC_URL"],
    mods.flatMap((m) =>
      m.configuration
        .filter((c) => c.kind === "environment")
        .map((c) => c.name),
    ),
  );
  score(
    "diagnostics",
    ["unresolved-local-import", "http-method-mismatch"],
    report.diagnostics.findings
      .map((f) => f.ruleId)
      .filter((id) =>
        [
          "unresolved-local-import",
          "http-method-mismatch",
          "api-endpoint-mismatch",
        ].includes(id),
      ),
  );
  const uncertain = [
    imports[7]?.status,
    imports[8]?.status,
    imports[10]?.status,
    imports[11]?.status,
    facts.find((r) => r.kind === "symbol" && r.label === "nope")?.state,
    facts.find((r) => r.kind === "adapter" && r.file === "dynamic.ts")?.state,
  ];
  console.log(JSON.stringify({ results, uncertain, status: report.status }));
  if (!process.argv.includes("--baseline")) {
    assert.deepEqual(uncertain, [
      "UNSUPPORTED",
      "AMBIGUOUS",
      "RESOLVED",
      "UNSUPPORTED",
      "UNSUPPORTED",
      "UNSUPPORTED",
    ]);
    assert(Object.values(results).every((r) => !r.fp && !r.fn));
    if (process.argv.includes("--live")) {
      const provider = createHttpProvider({
        kind: "llama.cpp",
        model: "llama-local",
        endpoint: "http://127.0.0.1:19431/v1/chat/completions",
      });
      for (const [question, expected] of [
        [
          "What database technology and model declarations are observed? Cite the static evidence.",
          /mongoose/i,
        ],
        [
          "Which HTTP method is registered by the API endpoint? Cite the endpoint evidence.",
          /\bGET\b/i,
        ],
        [
          "Do the static symbol calls prove authentication runs at runtime?",
          /cannot|does not|insufficient|no evidence|not prove/i,
        ],
        ["Can R987 identify an architecture policy?", null],
      ]) {
        const signal = AbortSignal.timeout(65000),
          t = performance.now();
        const prepared = prepareInvestigation(
          {
            scanId: "fixture",
            snapshot: projectScan(report),
            graph: new ArchitectureGraph(report.graph),
          },
          { question, category: "diagnostic" },
          signal,
        );
        try {
          const answer = await investigate(provider, prepared, signal);
          const ok = expected
            ? answer.claims.some(
                (c) =>
                  expected.test(c.text) &&
                  c.citations.some((ref) => ref.locations.length),
              ) ||
              (question.startsWith("Do ") &&
                answer.status === "insufficient-evidence")
            : answer.status === "insufficient-evidence" && !answer.metrics;
          console.log({
            question,
            ok,
            status: answer.status,
            ms: Math.round(performance.now() - t),
            tools: prepared.toolEvents,
          });
          if (!ok) process.exitCode = 1;
        } catch (error) {
          console.log({ question, code: error.code });
          process.exitCode = 1;
        }
      }
    }
    for (const change of [
      () => put("src/shared/a.ts", "export class Other{}"),
      () =>
        rename(join(root, "src/shared/a.ts"), join(root, "src/shared/b.ts")),
      () => unlink(join(root, "src/shared/b.ts")),
      () => put("src/tsconfig.json", "{}"),
      () =>
        put(
          "packages/lib/package.json",
          JSON.stringify({ name: "@demo/lib", exports: "./modern.js" }),
        ),
      () => put("src/index.ts", "export * from './cycle';"),
      () => put("server.ts", files["server.ts"].replace("/v1", "/v2")),
      () => put("data.ts", files["data.ts"].replace("Team", "Org")),
    ]) {
      await change();
      const warm = await scan(),
        cold = await scanRepository(root);
      const project = (r) => [
        r.staticAnalysis.modules,
        r.graph?.edges,
        r.diagnostics?.findings,
        r.system?.advanced,
        r.system?.relationships,
        r.system?.findings,
      ];
      assert.deepEqual(project(warm), project(cold));
    }
    console.log("Eight incremental mutations matched fresh analysis.");
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
