import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const destination = process.argv[2];
if (!destination) {
  console.error(
    "Usage: node tools/create-local-token.mjs <private-token-file>",
  );
  process.exitCode = 2;
} else {
  try {
    const file = resolve(destination);
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(file, randomBytes(32).toString("hex") + "\n", {
      mode: 0o600,
      flag: "wx",
    });
    console.log("Local token file created.");
  } catch {
    console.error(
      "Could not create token file. Verify the directory and choose an unused file.",
    );
    process.exitCode = 1;
  }
}
