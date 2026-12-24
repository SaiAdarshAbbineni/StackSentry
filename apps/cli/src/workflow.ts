import { Option, InvalidArgumentError } from "commander";
import type { Command } from "commander";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  scanRepository,
  observe,
  input,
  review,
  publicFile,
} from "@stacksentry/core";
import type { Review } from "@stacksentry/core";
import { gitReview, revision, validPath } from "./git.js";
type Format = "json" | "text" | "markdown" | "sarif";
interface Options {
  base?: string;
  head?: string;
  file?: string;
  quiet?: boolean;
  strict?: boolean;
  severity: "info" | "warning" | "error";
  format: Format;
}
const uri = (file: string) => file.split("/").map(encodeURIComponent).join("/");
export function render(report: Review, format: Format) {
  if (format === "json") return JSON.stringify(report);
  const { findings, coverage, impacts, changes } = report;
  if (format === "sarif") {
    const active = findings.filter((f) => f.side === "head");
    const ids = [...new Set(active.map((f) => f.rule))];
    return JSON.stringify({
      version: "2.1.0",
      $schema: "https://json.schemastore.org/sarif-2.1.0.json",
      runs: [
        {
          tool: {
            driver: {
              name: "StackSentry",
              rules: ids.map((id) => ({ id, shortDescription: { text: id } })),
            },
          },
          properties: {
            coverage,
            threshold: report.threshold,
            violations: report.violations,
          },
          results: active.map((f) => ({
            ruleId: f.rule,
            level: f.severity === "info" ? "note" : f.severity,
            message: { text: f.rule + " (" + f.certainty + "). " + f.guidance },
            properties: { certainty: f.certainty, state: f.state, coverage },
            locations: f.locations.map((p) => ({
              physicalLocation: {
                artifactLocation: { uri: uri(p.file) },
                region: { startLine: p.line, startColumn: p.column },
              },
            })),
          })),
        },
      ],
    });
  }
  const md = format === "markdown";
  function link(file: string, line: number) {
    const label = file + ":" + line;
    return md ? "[" + label + "](./" + uri(file) + "#L" + line + ")" : label;
  }
  return [
    (md ? "## " : "") + "StackSentry review (" + coverage + ")",
    report.violations + " threshold violations",
    ...(changes.uncertain
      ? ["Incomplete coverage. Absence and removals are uncertain."]
      : []),
    ...(changes.truncated ? ["Change list truncated."] : []),
    ...findings.map(
      (f) =>
        "- " +
        f.state +
        " " +
        f.rule +
        " [" +
        f.severity +
        ", " +
        f.certainty +
        "] " +
        f.locations
          .map((p) =>
            f.side === "base"
              ? "base " + p.file + ":" + p.line
              : link(p.file, p.line),
          )
          .join(", ") +
        " " +
        f.guidance,
    ),
    ...changes.added.map(
      (f) =>
        "- Added " +
        f.kind +
        " " +
        link(f.file, f.line) +
        " " +
        (f.to ?? f.ref),
    ),
    ...changes.removed.map(
      (f) =>
        "- " +
        (changes.uncertain
          ? "Unconfirmed removal"
          : f.kind === "endpoint"
            ? "Potential breaking API removal"
            : "Removed") +
        " " +
        f.kind +
        " base " +
        f.file +
        ":" +
        f.line +
        " " +
        (f.to ?? f.ref),
    ),
    ...impacts.flatMap((i) => [
      "- Potential impact (" +
        i.side +
        ") " +
        i.changed +
        " " +
        i.affected.join(", "),
      "  Direct dependencies " + i.direct.join(", "),
      ...i.paths.map((row) => "  - " + row.join(" <- ")),
    ]),
  ].join("\n");
}
function rev(value: string) {
  if (!revision.test(value))
    throw new InvalidArgumentError("Use HEAD or a full lowercase commit SHA.");
  return value;
}
export function workflows(
  program: Command,
  out: { writeOut(s: string): void; writeErr(s: string): void },
  fail: () => void,
  signal?: AbortSignal,
) {
  program
    .command("doctor")
    .description(
      "Check the local Node runtime and service configuration names.",
    )
    .action(() => {
      const ok =
        process.versions.node.startsWith("22.") &&
        Number(process.versions.node.split(".")[1]) >= 16;
      out.writeOut(
        JSON.stringify({
          schemaVersion: 1,
          node: process.versions.node,
          supported: ok,
          serviceConfigured:
            !!process.env.STACKSENTRY_TOKEN_FILE &&
            !!process.env.STACKSENTRY_ALLOWED_ROOTS,
        }) + "\n",
      );
      if (!ok) fail();
    });
  program
    .command("serve")
    .description("Start the prebuilt authenticated loopback service.")
    .action(async () => {
      const child = spawn(
        process.execPath,
        [fileURLToPath(new URL("../../server/dist/main.js", import.meta.url))],
        { stdio: "inherit", windowsHide: true, ...(signal ? { signal } : {}) },
      );
      const code = await new Promise<number | null>((ok, bad) => {
        child.on("error", bad);
        child.on("exit", ok);
      });
      if (code !== 0) fail();
    });
  program
    .command("status")
    .description("Read Git changes for the supplied authorized repository.")
    .argument("<repository>")
    .option("--base <sha>", "base commit", rev)
    .option("--head <sha>", "head commit", rev)
    .action(async (path: string, o: Options) => {
      if (!path.trim() || (o.head && !o.base))
        program.error("Supply a repository and --base for a range.");
      const { provenance, entries } = await gitReview(
        path,
        o.base,
        o.head,
        signal,
        true,
      );
      out.writeOut(
        JSON.stringify({
          schemaVersion: 1,
          ...provenance,
          branch: provenance.branch ? publicFile(provenance.branch) : null,
          entries: entries.map((e) => ({
            ...e,
            file: publicFile(e.file),
            ...(e.previous ? { previous: publicFile(e.previous) } : {}),
          })),
        }) + "\n",
      );
    });
  for (const name of ["diff", "impact", "export", "policy"]) {
    const command =
      name === "policy"
        ? program.command("policy").command("check")
        : program.command(name);
    command
      .description("Review a local directory or an explicit Git commit range.")
      .argument("<repository>")
      .option("--base <sha>", "base revision", rev)
      .option("--head <sha>", "head revision (default HEAD)", rev)
      .option("--file <path>", "relative impact seed")
      .option("--quiet", "suppress report output")
      .option("--strict", "fail incomplete scans")
      .addOption(
        new Option("--severity <level>")
          .choices(["info", "warning", "error"])
          .default("warning"),
      )
      .addOption(
        new Option("--format <type>")
          .choices(["text", "json", "markdown", "sarif"])
          .default("text"),
      )
      .action(async (path: string, o: Options) => {
        if (
          !path.trim() ||
          ((o.head || name === "diff") && !o.base) ||
          (o.file !== undefined && !validPath(o.file))
        )
          program.error(
            "Use a repository path, --base for comparison, and a safe relative --file.",
          );
        try {
          const git =
            o.base || (name === "impact" && !o.file)
              ? await gitReview(path, o.base, o.head, signal)
              : undefined;
          const base =
            git && "before" in git && git.before
              ? observe(input(git.before))
              : undefined;
          const head =
            git && "after" in git && git.after
              ? git.after
              : await scanRepository(path, signal ? { signal } : {});
          signal?.throwIfAborted();
          if (head.status === "failed" || head.status === "cancelled")
            throw new Error();
          if (o.base && !base) throw new Error();
          const files = o.file
            ? [o.file]
            : (git?.entries.flatMap((e) =>
                e.previous ? [e.previous, e.file] : [e.file],
              ) ?? []);
          const report = review(
            observe(input(head)),
            base,
            files,
            o.severity,
            signal,
          );
          const provenance = git
            ? {
                ...git.provenance,
                branch: git.provenance.branch
                  ? publicFile(git.provenance.branch)
                  : null,
              }
            : undefined;
          if (
            git &&
            o.base &&
            git.entries.some((e) =>
              [e.file, e.previous].some(
                (p) =>
                  p &&
                  /(^|\/)(stacksentry\.config\.json|\.gitignore)$/iu.test(p),
              ),
            )
          ) {
            report.coverage = "partial";
            report.changes.uncertain = true;
            for (const f of report.findings)
              if (f.state === "resolved") f.state = "unknown";
            out.writeErr(
              "Policy or ignore file changed. Review the scope independently.\n",
            );
          }
          if (!o.quiet)
            out.writeOut(
              render(
                { ...report, ...(provenance ? { provenance } : {}) },
                o.format,
              ) + "\n",
            );
          if (report.coverage === "partial") {
            out.writeErr(
              "Incomplete analysis. Review coverage, unsupported policy or impact limits.\n",
            );
            if (o.strict || name === "policy") fail();
          }
          if (name === "policy" && report.violations) fail();
        } catch {
          fail();
          out.writeErr(
            signal?.aborted
              ? "Cancelled.\n"
              : "Review unavailable. Check the repository, full commit IDs, Git history and supported file limits.\n",
          );
        }
      });
  }
}
