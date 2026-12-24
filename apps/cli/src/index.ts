#!/usr/bin/env node
import manifest from "../package.json" with { type: "json" };
import { runCli } from "./program.js";

const controller = new AbortController();
const cancel = () => controller.abort();
process.on("SIGINT", cancel);
process.on("SIGTERM", cancel);
try {
  process.exitCode = await runCli(
    process.argv.slice(2),
    manifest.version,
    {
      writeOut: (text) => process.stdout.write(text),
      writeErr: (text) => process.stderr.write(text),
    },
    controller.signal,
  );
} finally {
  process.off("SIGINT", cancel);
  process.off("SIGTERM", cancel);
}
