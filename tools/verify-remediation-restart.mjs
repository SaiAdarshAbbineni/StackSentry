import { fork } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdtemp, realpath, rm, stat, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import assert from "node:assert/strict";
import { ScanStorage } from "../packages/storage/dist/index.js";
import { ScanScheduler } from "../packages/jobs/dist/index.js";
import { createLocalApi } from "../apps/server/dist/index.js";

const parent = await mkdtemp(join(await realpath(tmpdir()), "ss-interrupt-"));
// Restart under the same temporary storage root.
process.env.TEMP = process.env.TMP = process.env.TMPDIR = parent;
const child = fork(
  new URL("./verify-remediation.mjs", import.meta.url),
  ["--interrupt-after-apply"],
  {
    env: { ...process.env, TMPDIR: parent, TMP: parent, TEMP: parent },
    windowsHide: true,
  },
);
const exited = once(child, "exit");
let app, store;
try {
  const [{ temp, route, digest }] = await Promise.race([
    once(child, "message", { signal: AbortSignal.timeout(45000) }),
    exited.then(() => {
      throw Error("Child exited before APPLIED");
    }),
  ]);
  assert.equal(dirname(temp), parent);
  child.kill("SIGKILL");
  await exited;
  const root = join(temp, "demo");
  const folder = join(parent, "stacksentry-review-" + route.split("/").at(-1));
  const metadata = await stat(folder);
  if (process.platform !== "win32") assert.equal(metadata.mode & 0o077, 0);
  assert.match(
    await readFile(join(folder, "compose.yaml"), "utf8"),
    /4321:8899/,
  );
  const token = randomBytes(32).toString("hex");
  store = new ScanStorage({ filename: join(temp, "history.sqlite") });
  app = createLocalApi({
    storage: store,
    jobs: new ScanScheduler(store),
    allowedRoots: [root],
    token,
    port: 0,
  });
  const headers = { host: "127.0.0.1:0", authorization: "Bearer " + token };
  const url = "/api/v1/" + route;
  assert.equal((await app.inject({ url, headers })).json().state, "APPLIED");
  const response = await app.inject({
    method: "POST",
    url: url + "/rollback",
    headers,
    payload: { digest },
  });
  assert.equal(response.json().state, "ROLLED_BACK");
  await assert.rejects(stat(folder), { code: "ENOENT" });
  assert.match(await readFile(join(root, "compose.yaml"), "utf8"), /4321:8123/);
  console.log(
    "Recovered forced stop at APPLIED and rolled back only isolated files",
  );
} finally {
  if (child.exitCode === null && child.signalCode === null)
    child.kill("SIGKILL");
  await exited;
  await app?.close();
  store?.close();
  await rm(parent, { recursive: true, force: true });
}
