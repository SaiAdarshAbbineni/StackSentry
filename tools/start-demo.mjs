import {
  mkdtemp,
  realpath,
  cp,
  readFile,
  writeFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { ScanStorage } from "../packages/storage/dist/index.js";
import { ScanScheduler } from "../packages/jobs/dist/index.js";
import { createLocalApi } from "../apps/server/dist/index.js";
import { registerDashboard } from "../apps/server/dist/dashboard.js";

const temp = await mkdtemp(join(await realpath(tmpdir()), "ss-product-"));
const root = join(temp, "system-demo"),
  port = 4318;
let app, storage;
try {
  await cp(
    fileURLToPath(new URL("./fixtures/system-demo/", import.meta.url)),
    root,
    { recursive: true },
  );
  const file = join(root, "compose.yaml");
  await writeFile(
    file,
    (await readFile(file, "utf8")).replace("5000:8080", "5000:8000"),
  );
  const token = randomBytes(32).toString("hex");
  await writeFile(join(temp, "session.token"), token, {
    flag: "wx",
    mode: 0o600,
  });
  storage = new ScanStorage({ filename: join(temp, "data", "history.sqlite") });
  app = createLocalApi({
    storage,
    jobs: new ScanScheduler(storage, { authorizeRoot: (p) => p === root }),
    allowedRoots: [root],
    demoRoot: root,
    port,
    token,
  });
  registerDashboard(
    app,
    fileURLToPath(new URL("../apps/dashboard/dist/", import.meta.url)),
  );
  await app.listen({ host: "127.0.0.1", port });
  console.log(
    "Synthetic demo at http://127.0.0.1:4318 · Open this private token file locally and paste its contents in Connect.\n" +
      join(temp, "session.token") +
      "\nPress Ctrl+C to stop and discard the demo.",
  );
  await new Promise((done) => {
    process.once("SIGTERM", done);
    process.once("SIGINT", done);
  });
} catch {
  console.error(
    "Demo unavailable. Build first and check that port 4318 is free.",
  );
  process.exitCode = 1;
} finally {
  await app?.close();
  storage?.close();
  await rm(temp, { recursive: true, force: true });
}
