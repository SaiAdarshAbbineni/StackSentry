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
import { createMockProvider } from "../packages/investigation/dist/index.js";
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

async function start(options = {}) {
  storage = new ScanStorage({ filename });
  const jobs = new ScanScheduler(storage, options);
  const investigationProvider = createMockProvider(async ({ context }) => {
    const data = JSON.parse(context);
    return {
      text: JSON.stringify(
        !data.toolEvents
          ? {
              tool: {
                name: "get_supporting_evidence",
                arguments: { citation: "R1" },
              },
            }
          : {
              status: "answered",
              claims: [
                {
                  kind: "observation",
                  text: data.earlierQuestions?.length
                    ? "This follow-up uses the original scan."
                    : "The fixture contains a static finding.",
                  citations: ["R1"],
                },
              ],
            },
      ),
    };
  }, true);
  app = createLocalApi({
    storage,
    jobs,
    token,
    allowedRoots: [root],
    port: 0,
    investigationProvider,
  });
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

async function completedAfter(id, sequence) {
  for (let tries = 0; tries < 100; tries++) {
    const job = storage.listScans({ repositoryId: id, limit: 1 })[0];
    if (job && job.sequence > sequence && job.status === "COMPLETED")
      return job;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("Expected a new completed production scan.");
}

try {
  for (const [path, contents] of Object.entries(fixtures.fullStack)) {
    const destination = join(root, ...path.split("/"));
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, contents);
  }
  await writeFile(
    join(root, "compose.yaml"),
    'services:\n  web:\n    image: nginx\n    depends_on: [missing]\n  api:\n    image: node\n    ports: ["8080:3000"]\n',
  );
  await writeFile(
    join(root, "stacksentry.config.json"),
    JSON.stringify({
      enabled: true,
      deployment: {
        file: "compose.yaml",
        bindings: [
          { service: "web", module: "apps/frontend/main.tsx" },
          { service: "api", module: "apps/backend/server.ts" },
        ],
      },
    }),
  );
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
  const registered = storage.listRepositories()[0];
  assert(registered);
  const initial = storage.listScans({
    repositoryId: registered.id,
    limit: 1,
  })[0];
  assert(initial);
  await page
    .getByRole("button", { name: "Incremental scan", exact: true })
    .click();
  const warm = await completedAfter(registered.id, initial.sequence);
  await page.getByText(/Reused source observations: [1-9]/).waitFor();
  const fullSnapshot = storage.getSnapshot(initial.id);
  const warmSnapshot = storage.getSnapshot(warm.id);
  assert.deepEqual(warmSnapshot.graph, fullSnapshot.graph);
  assert.deepEqual(warmSnapshot.findings, fullSnapshot.findings);
  const systemStart = performance.now();
  await page.getByRole("link", { name: "Architecture", exact: true }).click();
  await page
    .getByRole("heading", { name: "System architecture", exact: true })
    .waitFor();
  const systemMs = performance.now() - systemStart;
  const infrastructureStart = performance.now();
  await page.getByRole("button", { name: "compose.yaml", exact: true }).click();
  await page.getByRole("button", { name: "api", exact: true }).waitFor();
  await page.getByLabel("Infrastructure file").selectOption("compose.yaml");
  await page
    .getByText("Container 3000/tcp · Host 8080", { exact: true })
    .waitFor();
  await page
    .getByText("Selected deployment · standalone", { exact: true })
    .waitFor();
  await page
    .getByText(
      /Application association · explicit · apps\/backend\/server\.ts/u,
    )
    .waitFor();
  const infrastructureMs = performance.now() - infrastructureStart;
  const findingStart = performance.now();
  await page
    .getByRole("button", { name: "Declared service dependency is undefined" })
    .click();
  await page.getByRole("heading", { name: "Investigation context" }).waitFor();
  await page.getByText(/^compose\.yaml:4:\d+$/u).waitFor();
  const findingMs = performance.now() - findingStart;
  if (process.env.STACKSENTRY_SYSTEM_SCREENSHOT) {
    await mkdir(dirname(process.env.STACKSENTRY_SYSTEM_SCREENSHOT), {
      recursive: true,
    });
    await page.screenshot({
      path: process.env.STACKSENTRY_SYSTEM_SCREENSHOT,
      fullPage: true,
    });
  }
  const graphStart = performance.now();
  await page
    .getByRole("button", { name: "Detailed graph", exact: true })
    .click();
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
    .getByRole("button", { name: "Explain this finding", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Investigate this scan", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Investigate", exact: true }).click();
  await page.getByText("The fixture contains a static finding.").waitFor();
  await page
    .getByText(/Investigation tools: get_supporting_evidence/)
    .waitFor();
  await page
    .getByLabel("Question", { exact: true })
    .fill("What does the original finding show?");
  await page
    .getByRole("button", { name: "Ask follow-up", exact: true })
    .click();
  await page.getByText("This follow-up uses the original scan.").waitFor();
  await page
    .getByRole("button", { name: "Open finding 1", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Back to all findings", exact: true })
    .waitFor();
  await page
    .getByRole("link", { name: "Impact analysis", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Potential static impact" })
    .waitFor();
  await page.getByRole("link", { name: "Scan history", exact: true }).click();
  await page.getByRole("button", { name: "Open scan" }).first().waitFor();
  await page.getByRole("link", { name: "Repositories", exact: true }).click();
  await page.getByRole("button", { name: "Enable monitoring" }).click();
  const monitorBaseline = await completedAfter(registered.id, warm.sequence);
  await mkdir(join(root, "monitor-added"));
  await writeFile(
    join(root, "monitor-added", "feature.ts"),
    "export const observed = true;\n",
  );
  const changed = await completedAfter(registered.id, monitorBaseline.sequence);
  await page
    .getByRole("link", { name: "Architecture changes", exact: true })
    .click();
  await page.getByLabel("Before snapshot").selectOption(monitorBaseline.id);
  await page.getByLabel("After snapshot").selectOption(changed.id);
  await page
    .getByText("monitor-added/feature.ts", { exact: false })
    .first()
    .waitFor();
  await page.getByRole("link", { name: "Repositories", exact: true }).click();
  await page.getByRole("button", { name: "Pause monitoring" }).click();
  await page.getByRole("button", { name: "Resume monitoring" }).waitFor();
  await page.getByRole("button", { name: "Resume monitoring" }).click();
  await page.getByRole("button", { name: "Pause monitoring" }).waitFor();
  await page.getByRole("button", { name: "Stop monitoring" }).click();
  await page.getByRole("button", { name: "Enable monitoring" }).waitFor();

  await app.close();
  storage.close();
  const restarted = await start();
  await authenticate(page, restarted);
  await page
    .getByRole("button", { name: "fixture", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Enable monitoring" }).waitFor();
  await page.getByRole("link", { name: "Scan history", exact: true }).click();
  await page
    .locator(".history-row")
    .filter({ has: page.getByText(changed.id, { exact: true }) })
    .getByRole("button", { name: "Open scan" })
    .click();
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
  const registrationResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/api/v1/repositories",
  );
  await page.getByRole("button", { name: "Register repository" }).click();
  assert.equal((await registrationResponse).status(), 201);
  const selectedRepository = storage
    .listRepositories()
    .find(({ root }) => root === bigger);
  assert(selectedRepository);
  await page.waitForFunction(
    (id) => document.querySelector(".repository-strip select")?.value === id,
    selectedRepository.id,
  );
  await startButton.click();
  await page.getByText("Parsed source", { exact: true }).waitFor();
  const largeStart = performance.now();
  await page.getByRole("link", { name: "Architecture", exact: true }).click();
  await page
    .getByRole("button", { name: "Detailed graph", exact: true })
    .click();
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

  await page.getByRole("link", { name: "Repositories", exact: true }).click();
  const bare = join(root, "empty");
  await mkdir(bare);
  await page.getByLabel("Absolute repository path").fill(bare);
  await page.getByRole("button", { name: "Register repository" }).click();
  await page.waitForFunction(
    () =>
      document.querySelector(".repository-strip select")?.selectedOptions[0]
        ?.textContent === "empty",
  );
  await startButton.click();
  await page.getByText(/This inventory is empty/).waitFor();
  await writeFile(join(bare, "notes.txt"), "synthetic unsupported input");
  await startButton.click();
  await page.getByText(/No supported JavaScript/).waitFor();
  const switched = performance.now();
  await page.getByLabel("Snapshot", { exact: true }).selectOption({ index: 1 });
  await page.getByText(/This inventory is empty/).waitFor();
  const switchMs = performance.now() - switched;
  console.log(
    "Empty and unsupported repositories, snapshot switch ms",
    Math.round(switchMs),
  );
  // Exercise cancellation with real inputs, then force an actual worker deadline.
  for (let i = 0; i < 600; i += 30)
    await Promise.all(
      Array.from({ length: 30 }, (_, j) =>
        writeFile(
          join(bare, "file-" + (i + j) + ".ts"),
          "export const value=1;",
        ),
      ),
    );
  await startButton.click();
  await page.getByRole("button", { name: "Cancel scan" }).click();
  await page.getByText("The scan was cancelled.", { exact: true }).waitFor();
  await app.close();
  storage.close();
  const shortDeadline = await start({ timeoutMs: 1 });
  await authenticate(page, shortDeadline);
  await startButton.click();
  await page.getByText("TIMEOUT", { exact: true }).waitFor();
  await page.getByText("The scan failed.", { exact: true }).waitFor();
  console.log(
    "Verified real cancellation and failed scan after worker deadline",
  );
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      browser: browser.version(),
      initialMs: +initialMs.toFixed(1),
      systemMs: +systemMs.toFixed(1),
      infrastructureMs: +infrastructureMs.toFixed(1),
      findingMs: +findingMs.toFixed(1),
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
