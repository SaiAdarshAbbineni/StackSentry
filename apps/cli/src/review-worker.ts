import { parentPort, workerData } from "node:worker_threads";
import { input, observe, review, publicFile } from "@stacksentry/core";
import { gitReview } from "./git.js";
import { render } from "./workflow.js";

const port = parentPort;
if (!port) throw new Error("A local review worker is required.");
const { root, base, head } = workerData as {
  root: string;
  base: string;
  head: string;
};
const controller = new AbortController();
port.once("message", () => controller.abort());
try {
  const git = await gitReview(root, base, head, controller.signal);
  if (!git.before || !git.after) throw new Error();
  const files = git.entries.flatMap((e) =>
    e.previous ? [e.previous, e.file] : [e.file],
  );
  const report = review(
    observe(input(git.after)),
    observe(input(git.before)),
    files,
    "warning",
    controller.signal,
  );
  if (
    files.some((p) =>
      /(^|\/)(stacksentry\.config\.json|\.gitignore)$/iu.test(p),
    )
  ) {
    report.coverage = "partial";
    report.changes.uncertain = true;
    for (const f of report.findings)
      if (f.state === "resolved") f.state = "unknown";
  }
  const result = {
    ...report,
    provenance: {
      ...git.provenance,
      branch: git.provenance.branch ? publicFile(git.provenance.branch) : null,
    },
  };
  const data = {
    json: render(result, "json"),
    markdown: render(result, "markdown"),
    sarif: render(result, "sarif"),
    files: git.entries.map((e) => ({
      file: publicFile(e.file),
      previous: e.previous ? publicFile(e.previous) : null,
      code: e.unstaged,
    })),
  };
  if (Buffer.byteLength(JSON.stringify(data)) > 4000000) throw new Error();
  port.postMessage(data);
} catch {
  port.postMessage(null);
} finally {
  port.close();
}
