import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { cpus, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { scanRepository } from "../packages/core/dist/index.js";
import { ScanScheduler } from "../packages/jobs/dist/index.js";
import { ScanStorage } from "../packages/storage/dist/index.js";
import { createLocalApi } from "../apps/server/dist/index.js";

const missing = "compose-undefined-service";
const overlap = "compose-published-port-overlap";
const missingVariable = "configuration-contract-missing-variable";
const forbiddenDependency = "policy-forbidden-package-dependency";
const positive =
  'services:\n  api:\n    build: .\n    ports: ["8080:3000"]\n    depends_on: [missing]\n  web:\n    ports: ["8080:80"]\n';
const negative =
  'services:\n  api:\n    build: .\n    ports: ["8080:3000"]\n    depends_on: [web]\n  web:\n    ports: ["8080:80/udp"]\n';
const fixtures = [
  {
    name: "conflict-and-missing",
    yaml: positive,
    expected: [missing, overlap],
  },
  { name: "legitimate-repetition", yaml: negative, expected: [] },
  {
    name: "disjoint-interfaces",
    yaml: 'services:\n  a: {ports: ["127.0.0.1:8080:80"]}\n  b: {ports: ["192.0.2.5:8080:80"]}\n',
    expected: [],
  },
  {
    name: "optional-and-profiled",
    yaml: 'services:\n  a:\n    ports: ["8080:80"]\n    depends_on: {optional: {required: false}}\n  b:\n    profiles: [extras]\n    ports: ["8080:80"]\n',
    expected: [],
  },
  {
    name: "dynamic",
    yaml: 'services:\n  api: {ports: ["${PORT}:3000"]}\n',
    unsupported: true,
  },
  {
    name: "unsupported-merge",
    yaml: "services: &source {a: {}}\nother: *source\n",
    unsupported: true,
  },
  {
    name: "partial-inventory",
    yaml: positive,
    options: { maxFiles: 0 },
    unsupported: true,
  },
];
const root = await mkdtemp(
  join(await realpath(tmpdir()), "stacksentry-system-evaluation-"),
);
const measurements = [];
const profile = [];
const score = Object.fromEntries(
  [missing, overlap].map((id) => [
    id,
    { tp: 0, fp: 0, fn: 0, tn: 0, unsupported: 0 },
  ]),
);
let app;
let storage;
const contractScore = { tp: 0, fp: 0, fn: 0, tn: 0, unsupported: 0 };
const packageScore = { tp: 0, fp: 0, fn: 0, tn: 0, unsupported: 0 };
try {
  for (const fixture of fixtures) {
    const repo = join(root, fixture.name);
    await mkdir(repo);
    await writeFile(join(repo, "compose.yaml"), fixture.yaml);
    await writeFile(
      join(repo, "Dockerfile"),
      'FROM node:22\nEXPOSE 3000\nCMD ["fixture-private-command"]\n',
    );
    for (let i = 0; i < 3; i++) {
      const result = await scanRepository(repo, fixture.options ?? {});
      assert(result.system);
      measurements.push({
        elapsedMs: result.durationMs,
        systemMs: result.system.durationMs,
        infraMs: result.system.infrastructure.durationMs,
        graphStageMs:
          result.stages.find(({ stage }) => stage === "graph")?.durationMs ?? 0,
      });
      if (i > 0) continue;
      const observed = result.system.findings.map(({ ruleId }) => ruleId);
      if (fixture.unsupported) {
        assert.equal(result.system.status, "partial");
        assert.deepEqual(observed, []);
        for (const entry of Object.values(score)) entry.unsupported++;
      } else {
        assert.equal(result.system.status, "completed");
        for (const [id, entry] of Object.entries(score)) {
          const expected = fixture.expected.includes(id);
          const actual = observed.includes(id);
          entry[expected ? (actual ? "tp" : "fn") : actual ? "fp" : "tn"]++;
        }
        const available = new Set(
          [...result.evidence, ...result.system.sources].map(({ id }) => id),
        );
        assert(
          result.system.findings.every(
            (item) =>
              item.evidence.length > 0 &&
              item.evidence.every((id) => available.has(id)),
          ),
        );
        assert.deepEqual([...observed].sort(), [...fixture.expected].sort());
      }
      assert(
        !JSON.stringify(result.system).includes("fixture-private-command"),
      );
    }
  }
  const contractRepo = join(root, "environment-contract");
  await mkdir(contractRepo);
  await writeFile(
    join(contractRepo, "main.ts"),
    "export const mode = process.env.MODE;\n",
  );
  for (const fixture of [
    { variables: [], expected: true },
    { variables: ["MODE"], expected: false },
    { variables: [], partial: true },
  ]) {
    await writeFile(
      join(contractRepo, "stacksentry.config.json"),
      JSON.stringify({
        enabled: true,
        environmentContracts: [
          { module: "main.ts", variables: fixture.variables },
        ],
      }),
    );
    const result = await scanRepository(
      contractRepo,
      fixture.partial ? { maxFiles: 0 } : {},
    );
    assert(result.system);
    const findings = result.system.findings.filter(
      ({ ruleId }) => ruleId === missingVariable,
    );
    const actual = findings.length > 0;
    if (fixture.partial) {
      assert.equal(result.system.status, "partial");
      assert(!actual);
      contractScore.unsupported++;
    } else {
      assert.equal(result.system.status, "completed");
      contractScore[
        fixture.expected ? (actual ? "tp" : "fn") : actual ? "fp" : "tn"
      ]++;
      assert.equal(actual, fixture.expected);
      const evidence = new Set(
        [...result.evidence, ...result.system.sources].map(({ id }) => id),
      );
      assert(
        findings.every(
          (item) =>
            item.evidence.length === 2 &&
            item.evidence.every((id) => evidence.has(id)),
        ),
      );
    }
  }
  const policyRepo = join(root, "package-policy");
  for (const name of ["api", "shared"])
    await mkdir(join(policyRepo, "packages", name), { recursive: true });
  const writeJson = (file, value) =>
    writeFile(join(policyRepo, file), JSON.stringify(value));
  await writeJson("package.json", { workspaces: ["packages/*"] });
  await writeJson("packages/api/package.json", {
    name: "fixture-api",
    dependencies: { "fixture-shared": "*" },
  });
  await writeJson("packages/shared/package.json", { name: "fixture-shared" });
  const policyCli = (args) =>
    spawnSync(
      process.execPath,
      ["apps/cli/dist/index.js", "diagnose", policyRepo, ...args],
      { encoding: "utf8", timeout: 10000 },
    );
  for (const fixture of [
    { from: "fixture-api", to: "fixture-shared", expected: true },
    { from: "fixture-shared", to: "fixture-api", expected: false },
    { from: "../fixture-api", to: "fixture-shared", invalid: true },
  ]) {
    await writeJson("stacksentry.config.json", {
      enabled: true,
      forbiddenPackageDependencies: [{ from: fixture.from, to: fixture.to }],
    });
    const result = await scanRepository(policyRepo);
    assert(result.system);
    const findings = result.system.findings.filter(
      ({ ruleId }) => ruleId === forbiddenDependency,
    );
    const actual = findings.length > 0;
    const enforced = policyCli(["--fail-on-policy"]);
    assert.equal(
      enforced.status,
      fixture.expected || fixture.invalid ? 1 : 0,
      enforced.stderr,
    );
    assert.equal(policyCli([]).status, 0);
    if (fixture.invalid) {
      assert.equal(result.system.status, "partial");
      assert(!actual);
      packageScore.unsupported++;
    } else {
      assert.equal(result.system.status, "completed");
      packageScore[
        fixture.expected ? (actual ? "tp" : "fn") : actual ? "fp" : "tn"
      ]++;
      assert.equal(actual, fixture.expected);
      const evidence = new Set(
        [...result.evidence, ...result.system.sources].map(({ id }) => id),
      );
      assert(
        findings.every(
          (item) =>
            item.evidence.length >= 2 &&
            item.evidence.every((id) => evidence.has(id)),
        ),
      );
    }
  }
  const repo = join(root, fixtures[0].name);
  storage = new ScanStorage({ filename: join(root, "history.sqlite") });
  const registration = storage.registerRepository(repo);
  const jobs = new ScanScheduler(storage);
  const token = randomBytes(32).toString("hex");
  app = createLocalApi({ storage, jobs, token, allowedRoots: [repo], port: 0 });
  const request = (url) =>
    app.inject({
      url: "/api/v1" + url,
      headers: { host: "127.0.0.1:0", authorization: "Bearer " + token },
    });
  async function job(mode) {
    let scan;
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        stop();
        reject(new Error("Timed out waiting for stored system snapshot."));
      }, 15000);
      const stop = jobs.subscribe((event) => {
        if (
          event.scanId !== scan?.id ||
          ["QUEUED", "RUNNING"].includes(event.status)
        )
          return;
        stop();
        clearTimeout(timeout);
        if (event.status === "COMPLETED") resolve();
        else
          reject(new Error("Fixture worker did not complete: " + event.status));
      });
      scan = jobs.submit(registration.id, { mode });
    });
    return scan.id;
  }
  const started = performance.now();
  const before = await job("full");
  const fullJobMs = performance.now() - started;
  const stored = storage.getSnapshot(before);
  assert.equal(stored.system.findings.length, 2);
  const endpoint = "/scans/" + before + "/system";
  for (let i = 0; i < 7; i++) {
    const readStarted = performance.now();
    const snapshot = storage.getSnapshot(before);
    const snapshotReadMs = performance.now() - readStarted;
    const jsonStarted = performance.now();
    const bytes = Buffer.byteLength(JSON.stringify(snapshot));
    const snapshotJsonMs = performance.now() - jsonStarted;
    const apiStarted = performance.now();
    assert.equal((await request(endpoint)).json().status, "completed");
    profile.push({
      snapshotReadMs,
      snapshotJsonMs,
      apiMs: performance.now() - apiStarted,
      bytes,
    });
  }
  const context = (
    await request(
      endpoint +
        "/context?finding=" +
        encodeURIComponent(stored.system.findings[0].id),
    )
  ).json();
  assert(context.configuration.length > 0);
  assert.equal(
    (
      await app.inject({
        url: "/api/v1" + endpoint,
        headers: { host: "127.0.0.1:0" },
      })
    ).statusCode,
    401,
  );
  await writeFile(join(repo, "compose.yaml"), negative);
  const after = await job("incremental");
  assert.equal(storage.getSnapshot(after).system.findings.length, 0);
  const difference = (
    await request("/scans/" + before + "/compare?target=" + after)
  ).json();
  assert.equal(difference.systemStatus, "complete");
  assert.equal(difference.groups.systemFindings.counts.removed, 2);
  const older = storage.createScan(registration.id);
  storage.claimNextScan();
  const { system: _ignored, ...legacy } = stored;
  storage.finishScan(older.id, "COMPLETED", legacy);
  assert.equal(
    (await request("/scans/" + older.id + "/system")).statusCode,
    404,
  );
  assert.equal(
    (await request("/scans/" + older.id + "/compare?target=" + after)).json()
      .systemStatus,
    "unavailable-or-incomplete",
  );
  const cli = spawnSync(
    process.execPath,
    ["apps/cli/dist/index.js", "scan", repo, "--redacted"],
    { encoding: "utf8", timeout: 10000 },
  );
  assert.equal(cli.status, 0, cli.stderr);
  assert(!cli.stdout.includes(root) && !cli.stdout.includes("compose.yaml"));
  const summarize = (samples) =>
    Object.fromEntries(
      Object.keys(samples[0]).map((key) => {
        const ordered = samples.map((item) => item[key]).sort((a, b) => a - b);
        return [
          key,
          {
            median: ordered[Math.floor(ordered.length / 2)],
            min: ordered[0],
            max: ordered.at(-1),
          },
        ];
      }),
    );
  console.log(
    JSON.stringify({
      fixtureCount: fixtures.length,
      repetitions: 3,
      score: {
        ...score,
        [missingVariable]: contractScore,
        [forbiddenDependency]: packageScore,
      },
      contractFixtureCount: 3,
      packageFixtureCount: 3,
      timing: summarize(measurements),
      persistedSnapshot: summarize(profile),
      fullJobMs,
      processRssMiB: +(process.memoryUsage.rss() / 2 ** 20).toFixed(1),
      cpu: cpus()[0]?.model,
      memoryGiB: +(totalmem() / 2 ** 30).toFixed(1),
      node: process.version,
      platform: process.platform,
    }),
  );
} finally {
  await app?.close();
  storage?.close();
  await rm(root, { recursive: true, force: true });
}
