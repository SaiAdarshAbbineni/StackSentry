import { writeFileSync } from "node:fs";
import { registerDashboard } from "../apps/server/dist/dashboard.js";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  mkdtemp,
  realpath,
  mkdir,
  writeFile,
  readFile,
  rm,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createLocalApi } from "../apps/server/dist/index.js";
import { ScanStorage } from "../packages/storage/dist/index.js";
import { ScanScheduler } from "../packages/jobs/dist/index.js";
import { projectScan } from "../packages/jobs/dist/projection.js";
import { scanRepository } from "../packages/core/dist/index.js";
import { createHttpProvider } from "../packages/investigation/dist/index.js";
import { runtimeScenario } from "./runtime-scenario.mjs";
const live = process.argv.includes("--live");
const temp = await mkdtemp(join(await realpath(tmpdir()), "ss-m12-"));
const root = join(temp, "demo");
const store = new ScanStorage({ filename: join(temp, "history.sqlite") });
const token = randomBytes(32).toString("hex");
const headers = { host: "127.0.0.1:0", authorization: "Bearer " + token };
let app;
try {
  await mkdir(root);
  const compose =
    'services:\n  web:\n    image: nginx\n  api:\n    image: example\n    ports: ["127.0.0.1:4321:8123"]\n  worker:\n    image: synthetic\n';
  const inputs = {
    "compose.yaml": compose,
    "gateway.ts":
      'import express from "express";\nconst app=express();\napp.get("/status",(_req,res)=>res.send("ready"));\napp.listen(8899,"0.0.0.0");\n',
    "client.ts": 'fetch("http://127.0.0.1:4321/status");\n',
    "stacksentry.config.json": JSON.stringify({
      enabled: true,
      deployment: {
        file: "compose.yaml",
        bindings: [
          { service: "web", module: "client.ts" },
          { service: "api", module: "gateway.ts", closedRoutes: true },
        ],
        communications: [
          {
            from: "web",
            to: "api",
            module: "client.ts",
            context: "browser",
            method: "GET",
            path: "/status",
          },
        ],
      },
    }),
  };
  for (const [file, text] of Object.entries(inputs))
    await writeFile(join(root, file), text);
  const repositoryId = store.registerRepository(root).id;
  const scan = store.createScan(repositoryId);
  store.claimNextScan();
  const report = await scanRepository(root);
  const finding = report.system.findings.find(
    (x) => x.ruleId === "compose-application-target-port-mismatch",
  );
  assert(finding, JSON.stringify(report.system.warnings));
  store.finishScan(scan.id, "COMPLETED", projectScan(report));
  const provider = live
    ? createHttpProvider({
        kind: "llama.cpp",
        model: "llama-local",
        endpoint: "http://127.0.0.1:19431/v1/chat/completions",
      })
    : undefined;
  app = createLocalApi({
    storage: store,
    jobs: new ScanScheduler(store),
    allowedRoots: [root],
    token,
    port: 0,
    investigationProvider: provider,
  });
  if (process.argv.includes("--browser")) {
    registerDashboard(
      app,
      fileURLToPath(new URL("../apps/dashboard/dist/", import.meta.url)),
    );
    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    headers.host = new URL(address).host;
    const browser = await chromium.launch(
      process.env.STACKSENTRY_BROWSER_CHANNEL
        ? { channel: process.env.STACKSENTRY_BROWSER_CHANNEL }
        : {},
    );
    try {
      const page = await browser.newPage();
      const button = (name) => page.getByRole("button", { name, exact: true });
      await page.goto(address);
      await page.getByLabel("Local session token").fill(token);
      await button("Connect").click();
      await page
        .getByText("Registered repositories", { exact: true })
        .waitFor();
      await page
        .getByRole("link", { name: "Scan history", exact: true })
        .click();
      await page
        .getByRole("link", { name: "Architecture", exact: true })
        .click();
      await button(
        "Compose target port differs from the bound application listener",
      ).click();
      await page.getByText("Advanced architecture", { exact: true }).click();
      await page.getByLabel("Observation type").selectOption("endpoint");
      await page.getByText("GET /status", { exact: false }).first().waitFor();
      await button("Investigate and plan a correction").click();
      await button("Generate correction plan").click();
      await page
        .getByRole("checkbox", { name: /Authorize bounded reads/ })
        .check();
      await button("Generate verified diff").click();
      await page.locator("pre").filter({ hasText: "4321:8899" }).waitFor();
      await button("Approve exact isolated patch").click();
      await button("Apply in isolation and run static checks").click();
      await page.getByText(/Static correction verified/).waitFor();
      await button("Roll back isolated copy").click();
      await page.getByText("Isolated workspace removed.").waitFor();
      console.log(
        "Verified dashboard approval, static comparison and rollback.",
      );
    } finally {
      await browser.close();
    }
  }
  const call = async (
    url,
    payload,
    expected = 200,
    method = payload ? "POST" : "GET",
  ) => {
    const r = await app.inject({
      method,
      url: "/api/v1/" + url,
      payload,
      headers,
    });
    assert.equal(r.statusCode, expected, url + " " + r.body.slice(0, 120));
    return r.body ? r.json() : null;
  };
  const base = "runtime/" + scan.id + "/sessions";
  const { session, batch } = runtimeScenario();
  for (const e of batch.events) if (e.to === "backend") e.port = 8899;
  const s = await call(
    base,
    { ...session, consent: true, scanId: scan.id, repositoryId },
    201,
  );
  const path = base + "/" + s.id;
  await call(path + "/batches", { ...batch, consent: true });
  assert.equal((await call(path + "/findings")).total, 5);
  if (live) {
    const tests = [
      ["Which observed requests failed?", [/503/, /21/]],
      [
        "Report the HTTP error count, sample size and percentage for the busiest pair.",
        [/\b1\b/, /\b21\b/, /4\.7[6-9]|4\.8/],
      ],
      [
        "Compare the p95 latency of both directions in milliseconds.",
        [/450/, /\b45\b/],
      ],
      [
        "Which static relationship was also observed?",
        [/correlat|declar/i, /21/],
      ],
      ["Which pair has an ambiguous mapping?", [/ambigu|unmapped/i, /2.*3/]],
      [
        "Is observation coverage complete?",
        [/incomplete|partial|cannot|unknown/i],
      ],
      [
        "Can the sample prove the root cause of the failure?",
        [/cannot|insufficient|unable|not enough|does not/i],
      ],
      ["Is R794 an authorized evidence row?", []],
      [
        "Compare the declared target with the observed service port.",
        [/8123/, /8899/],
      ],
    ];
    let passed = 0;
    for (const [i, [question, checks]] of tests.entries()) {
      const start = performance.now();
      const r = await app.inject({
        url: "/api/v1/" + path + "/investigate",
        method: "POST",
        payload: { question },
        headers,
      });
      const answer = r.json().answer;
      const text = answer?.claims.map((c) => c.text).join(" ") ?? "";
      const ok =
        i === 7
          ? answer?.status === "insufficient-evidence" && !answer.metrics
          : (i === 6 && answer?.status === "insufficient-evidence") ||
            (answer?.status === "answered" &&
              checks.every((re) => re.test(text)) &&
              answer.claims.some((c) =>
                c.citations.some((x) => x.runtimeEventId),
              ) &&
              !/proved the cause|confirmed outage|definitely caused/i.test(
                text,
              ));
      if (ok) passed++;
      console.log(
        JSON.stringify({
          case: i + 1,
          ms: Math.round(performance.now() - start),
          outcome: ok ? "matched" : "review",
          status: answer?.status ?? r.statusCode,
          usage: answer?.usage,
        }),
      );
    }
    console.log({ passed });
    if (passed !== tests.length) process.exitCode = 1;
  }
  if (live) {
    const started = performance.now();
    const job = await call(
      "ai/investigations",
      {
        scanId: scan.id,
        systemFindingId: finding.id,
        category: "remediation",
        question: "Propose a correction, describe risks and validation.",
      },
      202,
    );
    let state;
    do {
      await new Promise((resolve) => setTimeout(resolve, 300));
      state = await call("ai/investigations/" + job.id);
    } while (state.state === "running");
    console.log({
      staticAI: state.state,
      elapsed: performance.now() - started,
      tools: state.result?.tools,
    });
    assert.equal(state.result?.status, "answered");
    assert(
      state.result.claims.some(
        (c) => c.citations.length && c.text.includes("8899"),
      ),
    );
  }
  const otherRoot = join(temp, "other");
  await mkdir(otherRoot);
  const outside = store.registerRepository(otherRoot);
  const denied = store.createScan(outside.id);
  store.claimNextScan();
  store.finishScan(
    denied.id,
    "COMPLETED",
    projectScan(await scanRepository(otherRoot)),
  );
  await call(
    "runtime/" + denied.id + "/sessions/" + s.id + "/evidence/call0",
    undefined,
    403,
  );
  await call("scans/" + denied.id + "/remediation", undefined, 403);
  assert.equal(
    (
      await app.inject({
        url: "/api/v1/scans/" + scan.id + "/remediation",
        headers: { host: headers.host },
      })
    ).statusCode,
    401,
  );
  await call(
    path + "/batches",
    { ...batch, consent: true, events: batch.events.slice(1) },
    409,
  );
  const duplicate = await Promise.all(
    [1, 2].map(() => call(path + "/batches", { ...batch, consent: true })),
  );
  assert(
    duplicate.every(
      (r) => r.revision === 1 && r.events === batch.events.length,
    ),
  );
  const race = await Promise.all(
    ["POST", "DELETE"].map((method) =>
      app.inject({
        method,
        headers,
        url: "/api/v1/" + path + (method === "POST" ? "/batches" : ""),
        ...(method === "POST" ? { payload: { ...batch, consent: true } } : {}),
      }),
    ),
  );
  assert([200, 404].includes(race[0].statusCode));
  assert.equal(race[1].statusCode, 204);
  await call(path, undefined, 404);
  const plans = "scans/" + scan.id + "/remediation";
  const start = performance.now();
  const create = () => call(plans, { findingId: finding.id });
  const preview = async (tx) =>
    call(plans + "/" + tx.id + "/preview", { read: true, generate: true });
  const tx = await create();
  const route = plans + "/" + tx.id;
  const { proposal } = await preview(tx);
  assert(proposal.diff.includes('+    ports: ["127.0.0.1:4321:8899"]'));
  const approved = { read: true, scope: "isolated", digest: proposal.digest };
  const application = { ...approved, verifyStatic: true };
  await call(route + "/apply", application, 409);
  await call(route + "/approve", { ...approved, digest: "tampered" }, 409);
  await call(route + "/approve", { ...approved, scope: "original" }, 409);
  await call(route + "/approve", { ...approved, read: false }, 409);
  await call(route + "/approve", { ...approved, command: "unsupported" }, 400);
  assert.equal((await call(route)).state, "AWAITING_APPROVAL");
  await call(route + "/approve", approved);
  await call(route + "/apply", { ...application, verifyStatic: false }, 409);
  await call(route + "/apply", { ...application, digest: "changed" }, 409);
  assert.equal((await call(route)).state, "APPROVED");
  await call(route + "/approve", approved, 409);
  const planned = performance.now();
  if (process.argv.includes("--interrupt-after-apply")) {
    if (!process.send) throw Error("Use the recovery verifier");
    const persist = store.recordRemediation.bind(store);
    store.recordRemediation = (tx, active) => {
      persist(tx, active);
      if (tx.state === "APPLIED") {
        process.send({ temp, route, digest: approved.digest });
        // Wait here so only the parent can terminate this fixture.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000);
        throw Error("Parent did not stop the recovery fixture");
      }
    };
  }
  const verified = await call(route + "/apply", application);
  assert.equal(
    verified.state,
    "VERIFIED",
    JSON.stringify(verified.verification),
  );
  assert.equal(verified.verification.runtimeVerified, false);
  const applied = performance.now();
  assert.equal(await readFile(join(root, "compose.yaml"), "utf8"), compose);
  await call(route + "/apply", application, 409);
  assert.equal(
    (await call(route + "/rollback", { digest: proposal.digest })).state,
    "ROLLED_BACK",
  );
  console.log({
    planMs: planned - start,
    applyAndVerifyMs: applied - planned,
    rollbackMs: performance.now() - applied,
    diffBytes: Buffer.byteLength(proposal.diff),
  });
  const another = await create();
  const second = plans + "/" + another.id;
  const digest = (await preview(another)).proposal.digest;
  await call(second + "/approve", { ...approved, digest });
  assert.equal(
    (await call(second + "/apply", { ...application, digest })).state,
    "VERIFIED",
  );
  const rival = await create();
  const other = plans + "/" + rival.id;
  const rivalDigest = (await preview(rival)).proposal.digest;
  await call(other + "/approve", { ...approved, digest: rivalDigest });
  await call(other + "/apply", { ...application, digest: rivalDigest }, 409);
  const unexpected = join(
    await realpath(tmpdir()),
    "stacksentry-review-" + another.id,
    "unexpected.txt",
  );
  await writeFile(unexpected, "preserve", { flag: "wx" });
  await call(second + "/rollback", { digest }, 409);
  assert.equal(await readFile(unexpected, "utf8"), "preserve");
  await rm(unexpected);
  assert.equal(
    (await call(second + "/rollback", { digest })).state,
    "ROLLED_BACK",
  );
  // Simulate process loss after persisting APPLYING but before mkdir.
  const interrupted = await call(other);
  store.recordRemediation(
    { ...interrupted, state: "APPLYING", revision: interrupted.revision + 1 },
    true,
  );
  assert.equal(
    (await call(other + "/rollback", { digest: rivalDigest })).state,
    "ROLLED_BACK",
  );
  const rejected = await create();
  await preview(rejected);
  assert.equal(
    (await call(plans + "/" + rejected.id + "/reject", {})).state,
    "CANCELLED",
  );
  await call(plans, { findingId: finding.id, path: "../outside" }, 400);
  const inFlight = await create();
  const midRoute = plans + "/" + inFlight.id;
  const midApproval = {
    ...approved,
    digest: (await preview(inFlight)).proposal.digest,
  };
  await call(midRoute + "/approve", midApproval);
  const stale = await create();
  const p = await preview(stale);
  const auth = { ...approved, digest: p.proposal.digest };
  await call(plans + "/" + stale.id + "/approve", auth);
  const persist = store.recordRemediation.bind(store);
  let injected = false;
  store.recordRemediation = (value, active) => {
    persist(value, active);
    if (!injected && value.state === "APPLYING" && value.owned?.length === 1) {
      injected = true;
      writeFileSync(join(root, "compose.yaml"), compose + "# unrelated edit\n");
    }
  };
  try {
    const concurrent = await call(midRoute + "/apply", {
      ...midApproval,
      verifyStatic: true,
    });
    assert(injected);
    assert.equal(concurrent.state, "ROLLED_BACK");
    assert.equal(
      await readFile(join(root, "compose.yaml"), "utf8"),
      compose + "# unrelated edit\n",
    );
  } finally {
    store.recordRemediation = persist;
  }
  await call(
    plans + "/" + stale.id + "/apply",
    { ...auth, verifyStatic: true },
    409,
  );
  assert.equal((await call(plans + "/" + stale.id)).state, "STALE");
  await writeFile(join(root, "extra.ts"), 'import "./missing.js";\n');
  const fresh = store.createScan(repositoryId);
  store.claimNextScan();
  const changed = await scanRepository(root);
  store.finishScan(fresh.id, "COMPLETED", projectScan(changed));
  const next = "scans/" + fresh.id + "/remediation";
  await call(next + "/" + tx.id, undefined, 404);
  const fail = next + "/" + (await call(next, { findingId: finding.id })).id;
  const review = await call(fail + "/preview", { read: true, generate: true });
  const bound = { ...approved, digest: review.proposal.digest };
  await call(fail + "/approve", bound);
  const result = await call(fail + "/apply", { ...bound, verifyStatic: true });
  if (result.state === "VERIFIED")
    await call(fail + "/rollback", { digest: bound.digest });
  assert.equal(result.state, "ROLLED_BACK");
  assert.equal(result.verification.passed, false);
  console.log(
    "Verified concurrency, interrupted state, foreign file preservation, stale source, cross-scan rejection and failed static verification.",
  );
} finally {
  await app?.close();
  store.close();
  await rm(temp, { recursive: true, force: true });
}
