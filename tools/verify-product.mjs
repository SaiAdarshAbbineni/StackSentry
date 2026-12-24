import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
export async function journey(address, token, base, head) {
  const browser = await chromium.launch(
    process.env.STACKSENTRY_BROWSER_CHANNEL
      ? { channel: process.env.STACKSENTRY_BROWSER_CHANNEL }
      : {},
  );
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 950 },
      reducedMotion: "reduce",
    });
    const errors = [];
    page.on("response", (r) => {
      if (r.status() >= 400)
        console.log(
          "Request failed",
          new URL(r.url()).pathname.split("/").pop(),
          r.status(),
        );
    });
    page.on("pageerror", (e) => errors.push(e.name));
    const link = (name) =>
      page.getByRole("link", { name, exact: true }).click();
    const button = (name) =>
      page.getByRole("button", { name, exact: true }).first();
    const connect = async () => {
      await page.getByLabel("Local session token").fill(token);
      await page.keyboard.press("Enter");
    };
    const start = performance.now();
    const measure = (label, from = start) =>
      console.log(label, Math.round(performance.now() - from), "ms");
    await page.goto(address);
    await page.getByLabel("Local session token").waitFor();
    measure("Connect form");
    await connect();
    await button("Register and scan demo").click();
    await button("View evidence").waitFor();
    measure("First finding");
    const inspect = performance.now();
    await button("View evidence").press("Enter");
    await page.locator(".proof").first().waitFor();
    assert(
      await button("Close evidence").evaluate(
        (el) =>
          el === document.activeElement &&
          getComputedStyle(el).outlineStyle !== "none",
      ),
    );
    measure("Inspect evidence", inspect);
    const shot = async (name) => {
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "Overflow " + name,
      );
      if (process.env.STACKSENTRY_PRODUCT_SHOTS)
        await page.screenshot({
          path: join(process.env.STACKSENTRY_PRODUCT_SHOTS, name + ".png"),
        });
    };
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => scrollTo(0, 0));
    await shot("small");
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.getByLabel("Appearance").selectOption("dark");
    await page.waitForSelector("html[data-theme=dark]");
    await shot("dark");
    await link("Diagnostics");
    await page.getByLabel("System severity").selectOption("error");
    await page.getByLabel("Component, package or rule").fill("forbid-layer");
    await page
      .locator(".issue")
      .getByText(/governance-forbid-layer/)
      .first()
      .waitFor();
    await link("Policies");
    await button("Authorize policy read").click();
    await page
      .getByText(/Use HTTP only/)
      .first()
      .waitFor();
    await link("Architecture changes");
    await page.reload();
    await connect();
    await page.getByLabel("Base revision").fill(base);
    await page.getByLabel("Head revision").fill(head);
    await button("Authorize Git comparison").click();
    await page.getByText("Potential impact paths", { exact: true }).click();
    await page.locator(".path-line").first().waitFor();
    await page.getByLabel("Report preview").selectOption("json");
    const download = page.waitForEvent("download");
    await button("Save report locally").click();
    const report = await readFile(await (await download).path(), "utf8");
    assert.equal(JSON.parse(report).provenance.head, head);
    assert(!report.includes(token) && !report.includes("CANARY"));
    assert(!page.url().includes(token));
    assert.deepEqual(errors, []);
    console.log(
      "Product demo, evidence, themes, policy, refresh, Git impact and JSON download passed",
    );
  } finally {
    await browser.close();
  }
}
