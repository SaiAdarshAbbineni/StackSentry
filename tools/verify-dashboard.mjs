import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { registerDashboard } from "../apps/server/dist/dashboard.js";
import { createLocalApi } from "../apps/server/dist/index.js";
import { ScanScheduler } from "../packages/jobs/dist/index.js";
import { ScanStorage } from "../packages/storage/dist/index.js";
import fixtures from "./intelligence-fixtures.json" with { type: "json" };

const temporary = await mkdtemp(
  join(await realpath(tmpdir()), "stacksentry-browser-"),
);
const root = join(temporary, "fixture");
const filename = join(temporary, "private", "history.sqlite");
const dist = fileURLToPath(new URL("../apps/dashboard/dist/", import.meta.url));
const token = randomBytes(32).toString("hex");
let browser;
let storage;
let app;

async function start() {
  storage = new ScanStorage({ filename });
  const jobs = new ScanScheduler(storage);
  app = createLocalApi({ storage, jobs, token, allowedRoots: [root], port: 0 });
  registerDashboard(app, dist);
  return app.listen({ port: 0, host: "127.0.0.1" });
}

async function authenticate(page, url) {
  await page.goto(url);
  await page.getByLabel("Local session token").fill(token);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page
    .getByRole("heading", { name: "Registered repositories" })
    .waitFor();
}

try {
  for (const [path, contents] of Object.entries(fixtures.fullStack)) {
    const destination = join(root, ...path.split("/"));
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, contents);
  }
  browser = await chromium.launch(
    process.env.STACKSENTRY_BROWSER_CHANNEL
      ? { channel: process.env.STACKSENTRY_BROWSER_CHANNEL }
      : {},
  );
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const launch = performance.now();
  const firstAddress = await start();
  await page.goto(firstAddress);
  await page.getByLabel("Local session token").fill("invalid-test-token");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page
    .getByRole("alert")
    .getByText("The local token was rejected.")
    .waitFor();
  await authenticate(page, firstAddress);
  const initialMs = performance.now() - launch;
  await page
    .getByText("No repositories on this page.", { exact: false })
    .waitFor();
  await page.getByLabel("Absolute repository path").fill(root);
  await page.getByRole("button", { name: "Register repository" }).click();
  const startButton = page.getByRole("button", { name: "Start scan" });
  await startButton.click();
  await page
    .getByText(/Scan queued|Scan running/)
    .first()
    .waitFor();
  await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
  await page.getByText("Parsed source", { exact: true }).waitFor();
  const graphStart = performance.now();
  await page.getByRole("link", { name: "Architecture", exact: true }).click();
  await page.getByRole("heading", { name: "Graph canvas" }).waitFor();
  await page.locator(".canvas canvas").first().waitFor({ state: "attached" });
  const graphMs = performance.now() - graphStart;
  await page.getByText("Accessible node list", { exact: false }).click();
  const filterStart = performance.now();
  await page.getByLabel("Search nodes").fill("main.tsx");
  await page
    .locator(".node-list")
    .getByRole("button", { name: /apps\/frontend\/main\.tsx/ })
    .first()
    .waitFor();
  const filterMs = performance.now() - filterStart;
  const selectionStart = performance.now();
  await page
    .locator(".node-list")
    .getByRole("button", { name: /apps\/frontend\/main\.tsx/ })
    .first()
    .click();
  await page.getByRole("heading", { name: /Outgoing dependencies/ }).waitFor();
  const selectionMs = performance.now() - selectionStart;
  await page.getByLabel("Search nodes").clear();
  const expansionStart = performance.now();
  await page.getByRole("button", { name: "Expand neighbors" }).click();
  await page.getByText("Expanded neighborhood", { exact: false }).waitFor();
  const expansionMs = performance.now() - expansionStart;
  if (process.env.STACKSENTRY_SCREENSHOT) {
    await mkdir(dirname(process.env.STACKSENTRY_SCREENSHOT), {
      recursive: true,
    });
    await page.screenshot({
      path: process.env.STACKSENTRY_SCREENSHOT,
      fullPage: true,
    });
  }

  await page.getByRole("link", { name: "Diagnostics", exact: true }).click();
  await page
    .getByText("HTTP method mismatch indicator", { exact: false })
    .click();
  await page.getByRole("heading", { name: "Source evidence" }).waitFor();
  await page
    .getByRole("link", { name: "Impact analysis", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Potential static impact" })
    .waitFor();
  await page.getByRole("link", { name: "Scan history", exact: true }).click();
  await page.getByRole("button", { name: "Open scan" }).waitFor();

  await app.close();
  storage.close();
  const restarted = await start();
  await authenticate(page, restarted);
  await page
    .getByRole("button", { name: /stacksentry-browser-/ })
    .first()
    .click();
  await page.getByRole("link", { name: "Scan history", exact: true }).click();
  await page.getByRole("button", { name: "Open scan" }).click();
  await page.getByText("Parsed source", { exact: true }).waitFor();
  const data = storage.listRepositories()[0];
  assert(data);
  const authorization = { Authorization: "Bearer " + token };
  const partial = await page.request.post(restarted + "/api/v1/scans", {
    headers: authorization,
    data: { repositoryId: data.id, maxFiles: 0 },
  });
  assert.equal(partial.status(), 202);
  const partialScan = await partial.json();
  const partialEvents = await page.request.get(
    restarted + "/api/v1/scans/" + partialScan.id + "/events",
    { headers: authorization },
  );
  assert.match(await partialEvents.text(), /"status":"PARTIAL"/u);
  await authenticate(page, restarted);
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await page.getByText("This scan is incomplete.", { exact: false }).waitFor();

  const bigger = join(root, "large-fixture");
  await mkdir(bigger);
  for (let index = 0; index < 120; index++) {
    const dependency = index ? `import "./part-${index - 1}.js";` : "";
    await writeFile(
      join(bigger, `part-${index}.ts`),
      dependency + `export const value = ${index};\n`,
    );
  }
  await page.getByRole("link", { name: "Repositories", exact: true }).click();
  await page.getByLabel("Absolute repository path").fill(bigger);
  await page.getByRole("button", { name: "Register repository" }).click();
  await page
    .locator(".repository-strip")
    .getByText(bigger, { exact: true })
    .waitFor();
  await startButton.click();
  await page.getByText("Parsed source", { exact: true }).waitFor();
  const largeStart = performance.now();
  await page.getByRole("link", { name: "Architecture", exact: true }).click();
  await page
    .getByText("Showing a bounded graph page.", { exact: false })
    .waitFor();
  await page.locator(".canvas canvas").first().waitFor({ state: "attached" });
  const largeGraphMs = performance.now() - largeStart;
  const layoutStart = performance.now();
  await page.getByRole("button", { name: "Use grid" }).click();
  await page.getByRole("button", { name: "Use force layout" }).waitFor();
  await page.locator(".canvas canvas").first().waitFor({ state: "attached" });
  const largeGridSwitchMs = performance.now() - layoutStart;
  const largeExpansionStart = performance.now();
  await page.getByRole("button", { name: "Expand neighbors" }).click();
  await page.getByText("Expanded neighborhood", { exact: false }).waitFor();
  const largeExpansionMs = performance.now() - largeExpansionStart;

  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      browser: browser.version(),
      initialMs: +initialMs.toFixed(1),
      graphMs: +graphMs.toFixed(1),
      filterMs: +filterMs.toFixed(1),
      selectionMs: +selectionMs.toFixed(1),
      expansionMs: +expansionMs.toFixed(1),
      largeGraphMs: +largeGraphMs.toFixed(1),
      largeGridSwitchMs: +largeGridSwitchMs.toFixed(1),
      largeExpansionMs: +largeExpansionMs.toFixed(1),
      historyAfterRestart: true,
    }),
  );
} finally {
  await browser?.close();
  await app?.close();
  storage?.close();
  await rm(temporary, { recursive: true, force: true });
}
