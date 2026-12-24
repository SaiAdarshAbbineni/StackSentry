import { lstatSync, readFileSync } from "node:fs";
import { delimiter, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ScanScheduler } from "@stacksentry/jobs";
import { createHttpProvider } from "@stacksentry/investigation";
import { defaultDatabasePath, ScanStorage } from "@stacksentry/storage";
import { createLocalApi } from "./index.js";
import { registerDashboard } from "./dashboard.js";
import { localDirectory, within } from "./security.js";

async function main(): Promise<void> {
  const tokenFile = process.env.STACKSENTRY_TOKEN_FILE;
  if (!tokenFile) throw new Error("Token file is required.");
  const metadata = lstatSync(tokenFile);
  if (
    !metadata.isFile() ||
    metadata.size > 128 ||
    (process.platform !== "win32" && (metadata.mode & 0o077) !== 0)
  ) {
    throw new Error("Token file must be private.");
  }
  const token = readFileSync(tokenFile, "utf8").trim();
  if (!/^[a-f0-9]{64}$/u.test(token)) throw new Error("Invalid token file.");
  const port = Number(process.env.STACKSENTRY_PORT ?? "4318");
  const providerKind = process.env.STACKSENTRY_AI_PROVIDER;
  if (
    providerKind &&
    providerKind !== "ollama" &&
    providerKind !== "llama.cpp" &&
    providerKind !== "openai-compatible"
  )
    throw new Error("Invalid investigation provider.");
  const credential = process.env.STACKSENTRY_AI_API_KEY;
  const investigationProvider =
    providerKind === "ollama" ||
    providerKind === "llama.cpp" ||
    (providerKind === "openai-compatible" &&
      process.env.STACKSENTRY_AI_EXTERNAL === "1")
      ? createHttpProvider({
          kind: providerKind,
          model: process.env.STACKSENTRY_AI_MODEL ?? "",
          endpoint: process.env.STACKSENTRY_AI_ENDPOINT ?? "",
          ...(credential && providerKind === "openai-compatible"
            ? { credential }
            : {}),
        })
      : undefined;
  const roots = (process.env.STACKSENTRY_ALLOWED_ROOTS ?? "")
    .split(delimiter)
    .filter(Boolean)
    .map(localDirectory);
  const filename = resolve(
    process.env.STACKSENTRY_DATABASE ?? defaultDatabasePath(),
  );
  if (roots.some((root) => within(root, filename)))
    throw new Error("Database must be outside authorized repository roots.");

  const storage = new ScanStorage({ filename });
  let jobs: ScanScheduler | undefined;
  try {
    jobs = new ScanScheduler(storage, {
      authorizeRoot: (path) => {
        try {
          const canonical = localDirectory(path);
          return roots.some((root) => within(root, canonical));
        } catch {
          return false;
        }
      },
    });
    const app = createLocalApi({
      storage,
      jobs,
      token,
      allowedRoots: roots,
      enableGit: process.env.STACKSENTRY_ENABLE_GIT === "1",
      port,
      ...(investigationProvider ? { investigationProvider } : {}),
      investigationContextBytes: Number(
        process.env.STACKSENTRY_AI_CONTEXT_BYTES ?? "12000",
      ),
    });
    registerDashboard(
      app,
      fileURLToPath(new URL("../../dashboard/dist/", import.meta.url)),
    );
    const close = () => {
      void app
        .close()
        .then(() => storage.close())
        .catch(() => {
          console.error("Local StackSentry shutdown failed.");
          process.exitCode = 1;
        });
    };
    process.once("SIGINT", close);
    process.once("SIGTERM", close);
    const address = await app.listen({ port, host: "127.0.0.1" });
    console.log("StackSentry is listening at " + address);
  } catch (error) {
    await jobs?.stop();
    storage.close();
    throw error;
  }
}

void main().catch(() => {
  console.error(
    "Could not start the local StackSentry API. Check its port, token file, roots, storage and model settings.",
  );
  process.exitCode = 1;
});
