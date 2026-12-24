// Windows developer smoke check. Never attach to a running profile.
import { _electron as electron } from "playwright";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import {
  mkdtemp,
  realpath,
  mkdir,
  writeFile,
  rm,
  cp,
  readFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { createLocalApi } from "../apps/server/dist/index.js";
import { ScanStorage } from "../packages/storage/dist/index.js";
import { ScanScheduler } from "../packages/jobs/dist/index.js";
const temp = await mkdtemp(join(await realpath(tmpdir()), "ss-vscode-"));
const root = join(temp, "example"),
  other = join(temp, "second"),
  workspace = join(temp, "fixture.code-workspace"),
  profile = join(temp, "profile");
let app, storage, host;
try {
  await cp("tools/fixtures/system-demo", root, { recursive: true });
  await mkdir(other);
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
  const web = join(root, "apps/web/main.tsx");
  await writeFile(
    web,
    'import "../api/main.js";\n' + (await readFile(web, "utf8")),
  );
  const file = join(root, "compose.yaml");
  await writeFile(
    file,
    (await readFile(file, "utf8")).replace("5000:8080", "5000:8000"),
  );
  await writeFile(
    workspace,
    JSON.stringify({ folders: [{ path: root }, { path: other }] }),
  );
  await mkdir(join(profile, "User"), { recursive: true });
  await writeFile(
    join(profile, "User/settings.json"),
    JSON.stringify({
      "window.dialogStyle": "custom",
      "workbench.startupEditor": "none",
      "telemetry.telemetryLevel": "off",
      "update.mode": "none",
      "git.enabled": false,
    }),
  );
  const token = randomBytes(32).toString("hex");
  storage = new ScanStorage({ filename: join(temp, "data", "history.sqlite") });
  app = createLocalApi({
    storage,
    jobs: new ScanScheduler(storage),
    allowedRoots: [root],
    port: 4318,
    token,
  });
  await app.listen({ host: "127.0.0.1", port: 4318 });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const install = join(process.env.LOCALAPPDATA, "Programs/Microsoft VS Code");
  execFileSync(
    join(install, "Code.exe"),
    [
      join(
        install,
        readFileSync(join(install, "bin/code.cmd"), "utf8").match(
          /([0-9a-f]{10})\\resources/u,
        )?.[1] ?? "",
        "resources/app/out/cli.js",
      ),
      "--user-data-dir=" + profile,
      "--extensions-dir=" + join(temp, "extensions"),
      "--install-extension",
      join(process.cwd(), "apps/vscode-extension/dist/stacksentry-local.vsix"),
    ],
    {
      env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
      windowsHide: true,
      stdio: "inherit",
    },
  );
  host = await electron.launch({
    executablePath: join(
      process.env.LOCALAPPDATA,
      "Programs/Microsoft VS Code/Code.exe",
    ),
    env,
    args: [
      "--user-data-dir=" + profile,
      "--extensions-dir=" + join(temp, "extensions"),

      "--skip-welcome",
      "--skip-release-notes",
      "--disable-updates",
      "--disable-telemetry",

      workspace,
    ],
  });
  const page = await host.firstWindow();
  page.setDefaultTimeout(20000);
  const press = (k) => page.keyboard.press(k);
  async function command(action) {
    console.log("Command", action);
    await press("F1");
    const input = page.locator(".quick-input-widget input:visible").first();
    await input.waitFor();
    await input.fill(">StackSentry: " + action);
    await page
      .locator(".quick-input-widget .monaco-list-row")
      .filter({ hasText: "StackSentry: " + action })
      .first()
      .click();
    await page
      .locator(".quick-input-widget .monaco-list-row")
      .filter({ hasText: "example" })
      .first()
      .click();
  }
  try {
    await page.locator(".monaco-workbench").waitFor();
    const trust = page.getByText(/Yes, I trust the authors/i).first();
    await page.waitForTimeout(3500);
    if (await trust.isVisible()) {
      await trust.click();
      console.log("Trusted disposable workspace");
    } else console.log("No trust prompt presented");
    await command("Scan");
    const consent = page.getByText("Authorize", { exact: true }).last();
    await consent.waitFor();
    await press("Escape");
    await consent.waitFor({ state: "hidden" });
    await command("Scan");
    await consent.click();
    const password = page.locator("input[type=password]:visible");
    await password.waitFor();
    await page.keyboard.insertText(token);
    await press("Enter");
    await page
      .getByText(/located of/)
      .first()
      .waitFor();
    console.log(
      await page
        .getByText(/located of/)
        .first()
        .textContent(),
    );
    await command("Evidence");
    await page
      .locator(".quick-input-widget .monaco-list-row")
      .filter({ hasText: "governance-forbid-layer" })
      .first()
      .click();
    await page.locator(".editor-instance .view-lines").first().waitFor();
    await command("Impact");
    // The output pane virtualizes older rows. Check the visible impact result.
    await page
      .locator(".panel .view-line")
      .filter({ hasText: "governance-forbid-layer" })
      .first()
      .waitFor();
    await command("Investigate");
    await page
      .getByText(/Configure a local model/)
      .first()
      .waitFor();
    console.log(
      "Verified multi-root, consent dismissal, scan, navigation, impact and AI unavailable",
    );
  } catch (e) {
    console.error(
      "Editor stopped",
      e.name,
      e.message.slice(0, 240),
      await page
        .locator(
          ".monaco-dialog-box .monaco-button,.quick-input-widget .monaco-list-row:visible",
        )
        .allTextContents(),
    );
    process.exitCode = 1;
  }
} finally {
  await host?.close();
  await app?.close();
  storage?.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 5 });
}
