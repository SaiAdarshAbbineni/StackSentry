import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { registerDashboard } from "../apps/server/dist/dashboard.js";
import { createLocalApi } from "../apps/server/dist/index.js";
import { ScanScheduler } from "../packages/jobs/dist/index.js";
import { ScanStorage } from "../packages/storage/dist/index.js";

const temp = await mkdtemp(join(await realpath(tmpdir()), "stacksentry-demo-"));
const fixture = fileURLToPath(
  new URL("./fixtures/system-demo/", import.meta.url),
);
const dist = fileURLToPath(new URL("../apps/dashboard/dist/", import.meta.url));
const root = join(temp, "system-demo");
const output = process.env.STACKSENTRY_DEMO_SCREENSHOTS;
const token = randomBytes(32).toString("hex");
let browser;
let storage;
let app;
try {
  await cp(fixture, root, { recursive: true });
  const compose = join(root, "compose.yaml");
  const fixed = await readFile(compose, "utf8");
  const broken = fixed.replace("5000:8080", "5000:8000");
  assert.notEqual(broken, fixed);
  await writeFile(compose, broken);
  storage = new ScanStorage({ filename: join(temp, "history.sqlite") });
  const jobs = new ScanScheduler(storage);
  app = createLocalApi({ storage, jobs, token, allowedRoots: [root], port: 0 });
  registerDashboard(app, dist);
  const address = await app.listen({ port: 0, host: "127.0.0.1" });
  browser = await chromium.launch(
    process.env.STACKSENTRY_BROWSER_CHANNEL
      ? { channel: process.env.STACKSENTRY_BROWSER_CHANNEL }
      : {},
  );
  const page = await browser.newPage({
    viewport: { width: 1440, height: 950 },
  });
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(address + "/")
      ? route.continue()
      : route.abort(),
  );
  await page.goto(address);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const heading = (name) => page.getByRole("heading", { name, exact: true });
  const go = (name) => page.getByRole("link", { name, exact: true }).click();
  async function capture(filename) {
    const visible = await page.locator("body").innerText();
    assert(
      !visible.includes(temp) && !visible.includes(token),
      "Screenshot contains private session data.",
    );
    if (!output) return;
    await mkdir(output, { recursive: true });
    await page.screenshot({
      path: join(output, filename),
      animations: "disabled",
    });
  }
  await page.getByLabel("Local session token").fill(token);
  await button("Connect").click();
  await heading("Registered repositories").waitFor();
  await button("Collapse navigation").click();
  await button("Expand navigation").waitFor();
  await button("Expand navigation").click();
  await page.getByLabel("Absolute repository path").fill(root);
  await button("Register repository").click();
  await button("Start scan").click();
  await page.getByText("Parsed source", { exact: true }).waitFor();
  const repo = storage.listRepositories()[0];
  const before = storage.listScans({ repositoryId: repo.id, limit: 1 })[0];
  assert.equal(before.status, "COMPLETED");
  const rule = "compose-application-target-port-mismatch";
  assert(
    storage
      .getSnapshot(before.id)
      .system.findings.some((finding) => finding.ruleId === rule),
  );
  await capture("overview.png");

  await go("Architecture");
  await heading("System architecture").waitFor();
  await page
    .getByText("communicates with · declared", { exact: false })
    .waitFor();
  await capture("architecture.png");
  await button("compose.yaml").click();
  await button("api").waitFor();
  await page.getByLabel("Infrastructure file").selectOption("compose.yaml");
  await page
    .getByText("Container 8000/tcp · Host 127.0.0.1:5000", { exact: true })
    .waitFor();
  await button(
    "Compose target port differs from the bound application listener",
  ).click();
  await heading("Investigation context").waitFor();
  await page
    .getByText(/^apps\/api\/main\.ts:\d+:\d+$/u)
    .first()
    .waitFor();
  await heading("Investigation context").evaluate((element) =>
    element.scrollIntoView({ block: "center" }),
  );
  await capture("evidence.png");
  await button("Detailed graph").click();
  await heading("Graph canvas").waitFor();
  await button("Fit graph").click();

  await writeFile(compose, fixed);
  await button("Incremental scan").click();
  await page.getByText(/Reused source observations: [1-9]/u).waitFor();
  const after = storage.listScans({ repositoryId: repo.id, limit: 1 })[0];
  assert.notEqual(after.id, before.id);
  assert.equal(after.status, "COMPLETED");
  await go("Architecture changes");
  await page.getByLabel("Before snapshot").selectOption(before.id);
  await page.getByLabel("After snapshot").selectOption(after.id);
  const systemFindings = page
    .locator("section.finding")
    .filter({ has: heading("System findings") });
  await systemFindings.getByText("0 added · 1 removed · 0 changed").waitFor();
  await systemFindings.scrollIntoViewIfNeeded();
  await capture("comparison.png");

  await go("Repositories");
  await button("Enable monitoring").click();
  await page.getByText("active · healthy", { exact: true }).waitFor();
  await button("Open latest completed scan").waitFor();
  await capture("monitoring.png");
  await button("Stop monitoring").click();
  await button("Enable monitoring").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Verified the offline demo in Chrome or Chromium: repository registration, port evidence, cached rescan, resolved advisory and monitoring.",
  );
} finally {
  await browser?.close();
  await app?.close();
  storage?.close();
  await rm(temp, { recursive: true, force: true });
}
