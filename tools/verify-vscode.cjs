const v = require("vscode");
const assert = require("node:assert/strict");
exports.run = async () => {
  const extension = v.extensions.getExtension(
    "stacksentry-local.stacksentry-local",
  );
  assert(extension);
  await extension.activate();
  const commands = await v.commands.getCommands();
  for (const entry of extension.packageJSON.contributes.commands)
    assert(commands.includes(entry.command));
  const fs = require("node:fs/promises");
  const { join } = require("node:path");
  const { identity } = require("../apps/vscode-extension/client.cjs");
  const { publishProblems } = require("../apps/vscode-extension/problems.cjs");
  const root = await fs.mkdtemp(
    join(await fs.realpath(require("node:os").tmpdir()), "ss14-problems-"),
  );
  const collection = v.languages.createDiagnosticCollection(
    "StackSentry-host-test",
  );
  try {
    const report = JSON.parse(
      await fs.readFile(join(__dirname, "../tmp/review.json"), "utf8"),
    );
    const web = join(root, "apps/web/main.tsx");
    await fs.mkdir(join(root, "apps/web"), { recursive: true });
    await fs.writeFile(web, 'import "../api/main.js";');
    await fs.writeFile(
      join(root, "compose.yaml"),
      "services:\n  web:\n    image: nginx",
    );
    const stamp = await identity(root);
    const items = await publishProblems(
      v,
      collection,
      report,
      root,
      stamp,
      Date.now() + 1,
      new AbortController().signal,
    );
    assert.equal(items.length, 2);
    const issue = v.languages
      .getDiagnostics(v.Uri.file(web))
      .find((d) => d.code === "governance-forbid-layer");
    assert(
      issue &&
        issue.range.start.line === 0 &&
        issue.severity === v.DiagnosticSeverity.Error,
    );
    assert(
      v.languages
        .getDiagnostics(v.Uri.file(join(root, "compose.yaml")))
        .some((d) => d.code === "deployment-api-contract-mismatch"),
    );
    const stale = await publishProblems(
      v,
      collection,
      report,
      root,
      stamp,
      0,
      new AbortController().signal,
    );
    assert.equal(stale.length, 0);
    console.log(
      "Verified two StackSentry Problems and stale evidence rejection",
    );
  } finally {
    collection.dispose();
    await fs.rm(root, { recursive: true, force: true });
  }
  await v.commands.executeCommand("stacksentry.disconnect");
  console.log(
    "StackSentry extension activated, six commands registered, disconnect executed in VS Code " +
      v.version,
  );
};
