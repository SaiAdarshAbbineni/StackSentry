import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  cp,
  readFile,
  writeFile,
  mkdtemp,
  realpath,
  rm,
  mkdir,
  rename,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalApi } from "../apps/server/dist/index.js";
import { createMockProvider } from "../packages/investigation/dist/index.js";
import { ScanScheduler } from "../packages/jobs/dist/index.js";
import { ScanStorage } from "../packages/storage/dist/index.js";
import { gitReview, changes } from "../apps/cli/dist/git.js";
import { render } from "../apps/cli/dist/workflow.js";
import { observe, input, review } from "../packages/core/dist/index.js";
import editor from "../apps/vscode-extension/client.cjs";
const temp = await mkdtemp(join(await realpath(tmpdir()), "ss-developer-")),
  root = join(temp, "example");
let app, storage;
const env = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
  GIT_AUTHOR_NAME: "Fixture",
  GIT_COMMITTER_NAME: "Fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.invalid",
  GIT_COMMITTER_EMAIL: "fixture@example.invalid",
};
for (const k of Object.keys(env))
  if (
    /^GIT_(DIR|WORK_TREE|INDEX|OBJECT|ALTERNATE|CONFIG_(KEY|VALUE|COUNT)|COMMON)/u.test(
      k,
    )
  )
    delete env[k];
function git(...args) {
  return execFileSync(
    "git",
    [
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=" + join(temp, "disabled"),
      ...args,
    ],
    { cwd: root, encoding: "utf8", env },
  ).trim();
}
function fixtureRevision() {
  git("add", "--all");
  const sha = git("commit-tree", git("write-tree"), "-m", "synthetic");
  git("update-ref", "HEAD", sha);
  return sha;
}
const bin = fileURLToPath(
  new URL("../apps/cli/dist/index.js", import.meta.url),
);
function cli(code, ...args) {
  const r = spawnSync(process.execPath, [bin, ...args], {
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(r.status, code, r.stderr + " " + r.stdout.slice(0, 350));
  return r.stdout;
}
const timing = {};
async function measure(name, fn) {
  const now = performance.now();
  const value = await fn();
  timing[name] = +(performance.now() - now).toFixed(2);
  return value;
}
try {
  await cp(
    fileURLToPath(new URL("./fixtures/system-demo", import.meta.url)),
    root,
    { recursive: true },
  );
  git("init", "--quiet", "--initial-branch=main");
  const config = join(root, "stacksentry.config.json");
  const policy = JSON.parse(await readFile(config, "utf8"));
  policy.governance = {
    version: 1,
    rules: [
      {
        kind: "forbid-layer",
        scope: "apps/web",
        target: "apps/api",
        severity: "error",
        rationale: "Use HTTP only",
      },
    ],
  };
  await writeFile(config, JSON.stringify(policy));
  const file = join(root, "apps/web/main.tsx");
  await writeFile(join(root, "apps/web/page.ts"), 'import "./main.js";');
  await writeFile(join(root, "old.ts"), "export const old = 1");
  const base = fixtureRevision();
  assert.equal(cli(0, "policy", "check", root, "--quiet"), "");
  const compose = join(root, "compose.yaml");
  await writeFile(
    compose,
    (await readFile(compose, "utf8")).replace(
      "image: nginx",
      "image: nginx\n    depends_on: [api]",
    ),
  );
  await writeFile(
    file,
    'import "../api/main.js";\n' + (await readFile(file, "utf8")),
  );
  const backend = join(root, "apps/api/main.ts");
  await writeFile(
    backend,
    (await readFile(backend, "utf8")).replace("app.get", "app.post") +
      '\nconst privateValue="CANARY_PRIVATE";',
  );
  await rename(join(root, "old.ts"), join(root, "renamed.ts"));
  const head = fixtureRevision();
  git("config", "core.fsmonitor", "nonexistent-untrusted-hook");
  const args = [root, "--base", base, "--head", head];
  const listed = await measure("gitRange", () =>
    gitReview(root, base, head, undefined, true),
  );
  assert.equal(listed.entries.length, 4);
  const range = await measure("rangeWithScans", () =>
    gitReview(root, base, head),
  );
  assert(
    range.entries.some(
      (x) => x.previous === "old.ts" && x.file === "renamed.ts",
    ),
  );
  const prior = observe(input(range.before)),
    next = observe(input(range.after));
  const seeds = range.entries.map((e) => e.file);
  await measure("impact", () => review(next, undefined, seeds));
  await measure("comparison", () => review(next, prior));
  const report = await measure("compareAndImpact", () =>
    review(
      next,
      prior,
      range.entries.map((e) => e.file),
    ),
  );
  const rules = report.findings
    .filter((f) => f.state === "introduced")
    .map((f) => f.rule);
  console.log("Observed", report.coverage, rules);
  assert.equal(report.coverage, "completed");
  assert(rules.includes("governance-forbid-layer"));
  assert(rules.includes("deployment-api-contract-mismatch"));
  assert(report.changes.added.some((x) => x.kind === "service"));
  assert(
    report.impacts.some((x) =>
      x.paths.some(
        (p) =>
          p.join(",") === "apps/api/main.ts,apps/web/main.tsx,apps/web/page.ts",
      ),
    ),
  );
  const result = JSON.parse(
    cli(1, "policy", "check", ...args, "--format", "json"),
  );
  assert.equal(result.provenance.head, head);
  assert(result.violations >= 2);
  const md = await measure("markdown", () => render(report, "markdown"));
  assert(md.includes("Potential breaking API"));
  const sarif = await measure("sarif", () => render(report, "sarif"));
  assert.deepEqual(
    JSON.parse(sarif),
    JSON.parse(cli(0, "export", ...args, "--format", "sarif")),
  );
  assert(
    ![md, sarif, JSON.stringify(result)].some(
      (s) =>
        s.includes("CANARY") || s.includes("127.0.0.1") || s.includes(temp),
    ),
  );
  if (process.argv.includes("--samples")) {
    await mkdir("tmp", { recursive: true });
    await writeFile("tmp/review.sarif", sarif);
    await writeFile("tmp/review.json", JSON.stringify(result));
    await writeFile("tmp/review.md", md);
  }
  cli(2, "diff", root, "--base", "HEAD;echo");
  cli(2, "impact", root, "--file", "../private");
  cli(1, "diff", root, "--base", "a".repeat(40));
  assert.throws(() => changes(Buffer.from(" M ../oops\0")));
  assert.throws(() => changes(Buffer.from(" M no-terminator")));
  assert.throws(() => changes(Buffer.from("?? file\0".repeat(2001))));
  await assert.rejects(gitReview(root, base, head, AbortSignal.abort()));
  storage = new ScanStorage({ filename: join(temp, "history.sqlite") });
  const token = randomBytes(32).toString("hex");
  app = createLocalApi({
    storage,
    jobs: new ScanScheduler(storage),
    port: 0,
    allowedRoots: [root],
    enableGit: true,
    demoRoot: root,
    token,
    investigationProvider: createMockProvider(async ({ context }) => {
      const data = JSON.parse(context);
      if (!data.toolEvents?.length)
        return {
          text: JSON.stringify({
            tool: { name: "get_system_architecture", arguments: {} },
          }),
        };
      const ref = data.rows.find((r) => r.kind === "system-architecture");
      return {
        text: JSON.stringify({
          status: "answered",
          claims: [
            {
              kind: "observation",
              text: "The scan includes application and service entities.",
              citations: [ref.handle],
            },
          ],
        }),
      };
    }, true),
  });
  const browserTest = process.argv.includes("--browser");
  if (browserTest) {
    const { registerDashboard } =
      await import("../apps/server/dist/dashboard.js");
    registerDashboard(
      app,
      fileURLToPath(new URL("../apps/dashboard/dist/", import.meta.url)),
    );
  }
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  const api = editor.client(token, address);
  await assert.rejects(api("/repositories", { root: temp }));
  if (browserTest)
    await (
      await import("./verify-product.mjs")
    ).journey(address, token, base, head);
  const repo = await api("/repositories", { root });
  const compare = "/repositories/" + repo.id + "/git-review";
  await assert.rejects(api(compare, { base, head }));
  await assert.rejects(api(compare, { base: "--help", head, consent: true }));
  await assert.rejects(
    editor.client("0".repeat(64), address)(compare, {
      base,
      head,
      consent: true,
    }),
  );
  const submit = () => api("/scans", { repositoryId: repo.id });
  const job = await submit(),
    route = "/scans/" + job.id;
  await editor.poll(api, route, undefined, () => {});
  await assert.rejects(
    editor.client("0".repeat(64), address)(route + "/review"),
  );
  const view = await measure("editorReview", () => api(route + "/review"));
  assert(view.findings.some((f) => f.rule === "governance-forbid-layer"));
  const stamp = await editor.identity(root);
  await editor.evidence(
    root,
    stamp,
    view.findings[0].locations[0],
    Date.now() + 1,
  );
  await assert.rejects(
    editor.evidence(
      root,
      stamp,
      { file: "../history.sqlite", line: 1, column: 1 },
      Date.now(),
    ),
  );
  const impact = await api(route + "/review?file=apps%2Fapi%2Fmain.ts");
  assert(impact.impacts[0].paths.length >= 2);
  const jobAI = await api("/ai/investigations", {
    scanId: job.id,
    question: "Explain this repository's architecture.",
    category: "overview",
  });
  const answer = await editor.poll(
    api,
    "/ai/investigations/" + jobAI.id,
    undefined,
    () => {},
  );
  assert.equal(answer.result.status, "answered");
  const newer = await submit();
  await editor.poll(api, "/scans/" + newer.id, undefined, () => {});
  await assert.rejects(api(route + "/review"));
  await assert.rejects(api(route + "/policy-review", { consent: true }));
  const latestPolicy = "/scans/" + newer.id + "/policy-review";
  await assert.rejects(api(latestPolicy, {}));
  assert((await api(latestPolicy, { consent: true })).rules.length);
  const originalPolicy = await readFile(config);
  await writeFile(config, "{}");
  await assert.rejects(api(latestPolicy, { consent: true }));
  await writeFile(config, originalPolicy);
  await app.close();
  app = undefined;
  await assert.rejects(api("/repositories"));
  await writeFile(join(root, "new.ts"), "");
  await writeFile(file, "");
  await rm(join(root, "renamed.ts"));
  git("add", "--", "new.ts");
  await writeFile(join(root, "untracked.ts"), "");
  const dirty = await measure("gitStatus", () => gitReview(root));
  assert(dirty.entries.some((e) => e.staged === "A"));
  for (const s of ["D", "M", "?"])
    assert(dirty.entries.some((e) => e.unstaged === s));
  await writeFile(config, "{");
  const policyEdit = fixtureRevision();
  assert.equal(
    JSON.parse(
      cli(
        1,
        "policy",
        "check",
        root,
        "--base",
        head,
        "--head",
        policyEdit,
        "--format",
        "json",
      ),
    ).coverage,
    "partial",
  );
  const partial = JSON.parse(
    cli(1, "policy", "check", root, "--strict", "--format", "json"),
  );
  assert.equal(partial.coverage, "partial");
  await symlink(
    temp,
    join(root, "redirect"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await assert.rejects(
    editor.evidence(
      root,
      stamp,
      { file: "redirect/history.sqlite", line: 1, column: 1 },
      Date.now() + 1,
    ),
  );
  await rm(join(root, "redirect"));
  await rename(root, join(temp, "previous"));
  await mkdir(root);
  await assert.rejects(
    editor.evidence(
      root,
      stamp,
      { file: "new.ts", line: 1, column: 1 },
      Date.now(),
    ),
  );
  console.log({
    files: range.entries.length,
    timing,
    violations: result.violations,
  });
} finally {
  await app?.close();
  storage?.close();
  await rm(temp, { recursive: true, force: true });
}
