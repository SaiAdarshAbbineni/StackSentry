import { expect, test } from "vitest";
import {
  mkdtemp,
  realpath,
  writeFile,
  unlink,
  rm,
  symlink,
  rename,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRepositoryText } from "@stacksentry/core";
import type { SourceFingerprint } from "@stacksentry/core";
import {
  hash,
  propose,
  readVerified,
  transition,
  validateProposal,
  safeName,
} from "../src/patch.js";
import type { RemediationTransaction } from "../src/patch.js";
const original = 'services:\r\n  # keep\r\n    ports: ["7001:6100"]\r\n';
function sample(): RemediationTransaction {
  return {
    schemaVersion: 1,
    id: "example",
    scanId: "scan",
    repositoryId: "repo",
    history: [],
    state: "PROPOSED",
    revision: 0,
    expires: 3000,
    plan: {
      schemaVersion: 1,
      repositoryId: "repo",
      scanId: "scan",
      candidate: {
        schemaVersion: 1,
        file: "compose.yaml",
        line: 3,
        published: 7001,
        target: 6100,
        listener: 6200,
        findingId: "binding",
        evidence: ["line3"],
        sources: [
          {
            schemaVersion: 1,
            path: "compose.yaml",
            sha256: hash(original),
            identity: "fixture",
            size: original.length,
          },
        ],
      },
      expectedImpact: "alignment",
      risks: "proxy",
      limitations: "static",
      verification: { schemaVersion: 1, scope: "static-subset", checks: [] },
    },
  };
}
test("zero-context hunk preserves exact CRLF and surrounding comments", () => {
  const t = sample(),
    { result, proposal } = propose(t, original);
  expect(result).toBe('services:\r\n  # keep\r\n    ports: ["7001:6200"]\r\n');
  expect(proposal.diff).toContain(
    '@@ -3,1 +3,1 @@\n-    ports: ["7001:6100"]\r\n+    ports: ["7001:6200"]\r\n',
  );
  for (const diff of [
    proposal.diff.repeat(2),
    proposal.diff.replace("-3", "-4"),
    proposal.diff + "x".repeat(2049),
    proposal.diff.replace("6200", "6300"),
  ])
    expect(() =>
      validateProposal(t, original, { ...proposal, diff }),
    ).toThrow();
  expect(() => validateProposal(t, original + " ", proposal)).toThrow();
  expect(() =>
    validateProposal({ ...t, id: "other" }, original, proposal),
  ).toThrow();
  expect(() => transition(t, "APPLIED")).toThrow();
  expect(() => transition(transition(t, "CANCELLED"), "APPROVED")).toThrow();
});
test.each([
  "../compose.yaml",
  "C:/compose.yaml",
  "/etc/shadow",
  ".env",
  "dist/compose.yaml",
  "secret.ts",
  "a.generated.js",
  "node_modules/file.js",
  "\\\\server\\file",
  "a.ts:stream",
])("rejects unsupported targets %s", (name) =>
  expect(safeName(name)).toBe(false),
);
test("deleted, substituted, binary, oversized and linked files never satisfy an original fingerprint", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "ss-patch-"));
  const file = join(root, "compose.yaml");
  try {
    await writeFile(file, original);
    const seen: SourceFingerprint[] = [];
    await readRepositoryText(root, "compose.yaml", 65536, undefined, (fp) =>
      seen.push(fp),
    );
    const fp = seen[0];
    if (!fp) throw new Error("missing fingerprint");
    await expect(readVerified(root, fp)).resolves.toBe(original);
    await rename(file, file + ".old");
    await expect(readVerified(root, fp)).rejects.toThrow();
    for (const content of [
      original,
      Buffer.from([255, 0]),
      "a".repeat(65537),
    ]) {
      await writeFile(file, content);
      await expect(readVerified(root, fp)).rejects.toThrow();
    }
    await unlink(file);
    if (process.platform === "win32") await symlink(root, file, "junction");
    else await symlink(file + ".old", file);
    await expect(readVerified(root, fp)).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
