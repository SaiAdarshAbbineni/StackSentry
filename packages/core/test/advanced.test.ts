import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { expect, test } from "vitest";
import { scanRepository } from "../src/index.js";
import { governance } from "../src/system-policy.js";

async function fixture(files: Record<string, string>) {
  const root = await mkdtemp(join(await realpath(tmpdir()), "ss-advanced-"));
  try {
    for (const [path, value] of Object.entries(files)) {
      const name = join(root, path);
      await mkdir(dirname(name), { recursive: true });
      await writeFile(name, value);
    }
    return await scanRepository(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const rule = {
  kind: "forbid-layer",
  scope: "ui",
  target: "data",
  severity: "error",
  rationale: "Use service contracts",
};
test("governance rejects extra keys, invalid dates and executable policy shapes", () => {
  for (const input of [
    { version: 2, rules: [] },
    { version: 1, rules: [{ ...rule, run: "script" }] },
    { version: 1, rules: [rule, rule] },
    {
      version: 1,
      rules: [{ ...rule, suppress: { reason: "temp", until: "2026-02-31" } }],
    },
    { version: 1, rules: [{ ...rule, scope: "../ui" }] },
  ])
    expect(governance(input)).toBeUndefined();
});
test("layer, cycle, endpoint and environment policies preserve observed facts and suppression", async () => {
  const rules = [
    rule,
    { ...rule, kind: "forbid-cycle", scope: "ui/a.ts", target: "self" },
    {
      ...rule,
      kind: "require-endpoint",
      scope: "ui/a.ts",
      target: "POST /health",
    },
    {
      ...rule,
      kind: "require-variable",
      scope: "ui/a.ts",
      target: "BASE_URL",
      suppress: { reason: "pending relocation" },
    },
  ];
  const r = await fixture({
    "ui/a.ts":
      'import "../data/b"; import express from "express";const app=express();app.get("/health",handler);',
    "data/b.ts": 'import "../ui/a";',
    "stacksentry.config.json": JSON.stringify({
      enabled: true,
      governance: { version: 1, rules },
    }),
  });
  expect(r.system?.findings.map((f) => f.ruleId).sort()).toEqual([
    "governance-forbid-cycle",
    "governance-forbid-layer",
    "governance-require-endpoint",
  ]);
  expect(r.system?.findings.every((f) => f.severity === "error")).toBe(true);
  expect(r.system?.advanced?.rows.some((f) => f.target === "Suppressed")).toBe(
    true,
  );
  expect(r.system?.advanced?.rows.some((f) => f.target.includes("SCC 2"))).toBe(
    true,
  );
});
test("cross-file mounted parameters match callers and ambiguous barrels do not acquire call edges", async () => {
  const r = await fixture({
    "router.ts":
      'import {Router} from "express";export const router=Router();router.get("/people/:id",fn);',
    "index.ts":
      'import express from "express";import {router as users} from "./router";const app=express();app.use("/api",users);app.listen(3131);',
    "barrel.ts": 'export * from "./a";export * from "./b";',
    "a.ts": "export function run(){}",
    "b.ts": "export function run(){}",
    "client.ts":
      'import {run} from "./barrel";run();fetch("http://localhost:3131/api/people/27");',
  });
  expect(r.system?.advanced?.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ target: "GET /api/people/:id" }),
      expect.objectContaining({ label: "run", state: "AMBIGUOUS" }),
    ]),
  );
  expect(r.system?.relationships.some((e) => e.kind === "CALLS_SYMBOL")).toBe(
    false,
  );
  expect(
    r.system?.relationships.some((e) => e.kind === "COMMUNICATES_WITH"),
  ).toBe(true);
  expect(r.diagnostics?.findings).toEqual([]);
});
test("conditional and computed routes suppress absence diagnostics", async () => {
  for (const dynamic of [
    'if(enabled) app.post("/other",fn);',
    'app[method]("/other",fn);',
    'app.use("/api",r);r.use("/again",r);',
  ]) {
    const r = await fixture({
      "server.ts":
        'import express from "express";const app=express(),r=express.Router();app.get("/health",fn);app.listen(3030);' +
        dynamic +
        'fetch("http://localhost:3030/missing");',
    });
    expect(
      r.system?.advanced?.rows.find((f) => f.kind === "adapter")?.state,
    ).toBe("UNSUPPORTED");
    expect(r.diagnostics?.findings).toEqual([]);
  }
});
test("Mongoose references link unique local declarations without retaining query or connection values", async () => {
  const r = await fixture({
    "data.ts":
      'import m from "mongoose";const team=new m.Schema({});const owner=new m.Schema({team:{ref:"Team"}});const Team=m.model("Team",team);const User=m.model("User",owner);User.findOne({secret:"CANARY"});m.connect("CANARY");',
  });
  const kinds = r.system?.relationships.map((e) => e.kind);
  expect(kinds).toEqual(
    expect.arrayContaining([
      "DECLARES_MODEL",
      "REFERENCES_MODEL",
      "ACCESSES_MODEL",
    ]),
  );
  expect(JSON.stringify(r.system)).not.toContain("CANARY");
});

test("overlay projection combines only declared environment names on one compatible pair", async () => {
  const base =
    "services:\n  web:\n    image: node\n    environment:\n      BASE_URL: CANARY\n";
  for (const other of [
    "    environment:\n      PUBLIC_URL: CANARY\n",
    '    ports: ["4321:8888"]\n',
  ]) {
    const report = await fixture({
      "compose.yaml": base,
      "compose.override.yaml": "services:\n  web:\n" + other,
    });
    const rows = report.system?.advanced?.rows ?? [];
    expect(JSON.stringify(report.system)).not.toContain("CANARY");
    if (other.includes("PUBLIC_URL"))
      expect(rows.some((r) => r.target === "BASE_URL, PUBLIC_URL")).toBe(true);
    else
      expect(
        rows.some(
          (r) => r.state === "UNSUPPORTED" && r.label === "Compose override",
        ),
      ).toBe(true);
  }
});
test("scope policies compare exact package directions and expired exceptions", async () => {
  const rules = [
    {
      ...rule,
      kind: "forbid-package",
      scope: "ui",
      target: "store",
      suppress: { reason: "legacy", until: "2020-01-01" },
    },
    { ...rule, kind: "allow-package-only", scope: "ui", target: "api" },
  ];
  const report = await fixture({
    "package.json": JSON.stringify({
      name: "root",
      workspaces: ["packages/*"],
    }),
    "packages/ui/package.json": JSON.stringify({
      name: "ui",
      dependencies: { store: "*" },
    }),
    "packages/ui/main.ts": 'import "store";',
    "packages/store/package.json": JSON.stringify({ name: "store" }),
    "stacksentry.config.json": JSON.stringify({
      enabled: true,
      governance: { version: 1, rules },
    }),
  });
  expect(report.system?.findings.map((f) => f.ruleId).sort()).toEqual([
    "governance-allow-package-only",
    "governance-forbid-package",
  ]);
});

test("client observations omit private request paths in the system snapshot", async () => {
  const r = await fixture({
    "client.ts":
      'fetch("https://example.test/api/fixture-private-marker");fetch("/fixture-private-marker");',
  });
  expect(
    r.system?.advanced?.rows
      .filter((row) => row.kind === "client")
      .map((row) => row.target),
  ).toEqual(["GET", "GET"]);
  expect(JSON.stringify(r.system)).not.toContain("fixture-private-marker");
});

test("oversized merged names retain declarations without invalidating the snapshot", async () => {
  const compose = (prefix: string) =>
    "services:\n  web:\n    environment:\n" +
    Array.from(
      { length: 64 },
      (_, index) => "      " + prefix.repeat(48) + index + ": CANARY\n",
    ).join("");
  const report = await fixture({
    "compose.yaml": compose("A"),
    "compose.override.yaml": compose("B"),
  });
  const projection = report.system?.advanced;
  expect(projection?.partial).toBe(true);
  expect(
    projection?.rows.filter((r) => r.reason === "Declared environment name"),
  ).toHaveLength(128);
  expect(projection?.rows.every((r) => r.target.length <= 4608)).toBe(true);
});
