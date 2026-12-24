import {
  Command,
  CommanderError,
  InvalidArgumentError,
  Option,
} from "commander";
import {
  profileRepository,
  scanRepository,
  DiscoveryError,
} from "@stacksentry/core";
import type { ScanReport } from "@stacksentry/core";
import { diagnosticLines, escapeDisplay, graphLine } from "./report-output.js";

import { workflows } from "./workflow.js";
interface CliOutput {
  writeOut(text: string): void;
  writeErr(text: string): void;
}

type ExitCode = 0 | 1 | 2;

function pathArgument(path: string): string {
  if (!path.trim())
    throw new InvalidArgumentError("Repository path must not be blank.");
  return path;
}

function formatOption(): Option {
  return new Option("--format <format>", "output format").choices([
    "text",
    "json",
  ]);
}

function reportError(report: ScanReport, output: CliOutput): void {
  const missing = report.warnings.some(({ code }) => code === "ROOT_NOT_FOUND");
  output.writeErr(
    missing
      ? "error: The repository directory does not exist.\n"
      : `error: Repository analysis was ${report.status}.\n`,
  );
}

export async function runCli(
  args: readonly string[],
  version: string,
  output: CliOutput,
  signal?: AbortSignal,
): Promise<ExitCode> {
  let exitCode: ExitCode = 0;
  const program = new Command()
    .name("stacksentry")
    .description(
      "Architecture intelligence and diagnostics for software repositories.",
    )
    .version(version, "-v, --version")
    .configureOutput(output)
    .exitOverride();

  program
    .command("scan")
    .description("Analyze a repository and summarize its architecture.")
    .addOption(
      new Option(
        "--json",
        "emit the legacy repository profile as JSON",
      ).conflicts("format"),
    )
    .addOption(formatOption())
    .addOption(
      new Option(
        "--redacted",
        "emit a shareable JSON summary with counts and fixed codes",
      ).conflicts(["json", "format"]),
    )
    .argument("<repository-path>", "path to the repository", pathArgument)
    .action(
      async (
        path: string,
        options: {
          json?: boolean;
          format?: "text" | "json";
          redacted?: boolean;
        },
      ) => {
        const started = performance.now();
        const scanOptions = signal ? { signal } : {};
        const report = options.json
          ? null
          : await scanRepository(path, scanOptions);
        const result = report
          ? report.profile
          : await profileRepository(path, scanOptions);
        if (report && options.redacted) {
          output.writeOut(
            JSON.stringify({
              schemaVersion: 1,
              status: report.status,
              files: report.profile?.statistics.filesDiscovered ?? 0,
              graph: report.graphSummary,
              diagnostics: report.diagnostics?.statistics.severity ?? null,
              system: report.system
                ? {
                    status: report.system.status,
                    entities: report.system.entities.length,
                    findings: report.system.findings.length,
                  }
                : null,
            }) + "\n",
          );
          if (report.status !== "completed") exitCode = 1;
          return;
        }
        if (report && options.format === "json") {
          output.writeOut(escapeDisplay(JSON.stringify(report)) + "\n");
          if (report.status !== "completed") {
            exitCode = 1;
            reportError(report, output);
          }
          return;
        }
        if (!result && report) {
          exitCode = 1;
          reportError(report, output);
          return;
        }
        if (!result) return;
        const status = report?.status ?? result.status;
        const durationMs = Number((performance.now() - started).toFixed(1));
        const { statistics } = result;
        const { directories, sensitiveFiles, links, gitignore } =
          statistics.ignored;
        if (options.json) {
          output.writeOut(
            escapeDisplay(JSON.stringify({ ...result, durationMs })) + "\n",
          );
        } else
          output.writeOut(
            [
              `Repository: ${escapeDisplay(result.root)}`,
              `Status: ${status}`,
              `Files: ${statistics.filesDiscovered}`,
              `Directories visited: ${statistics.directoriesVisited}`,
              `Discovery status: ${result.discoveryStatus}`,
              `Ignored entries: ${directories + sensitiveFiles + links + gitignore} (directories: ${directories}, sensitive: ${sensitiveFiles}, links: ${links}, gitignore: ${gitignore})`,
              `File categories: ${Object.entries(result.categories)
                .map(([category, count]) => `${category}=${count}`)
                .join(", ")}`,
              `Languages: ${result.languages.map(({ syntax, files, sizeBytes }) => `${syntax}: ${files} file(s), ${sizeBytes} bytes`).join("; ") || "none"}`,
              `Packages: ${result.packages.length}`,
              `Technologies: ${result.technologies.length}`,
              ...result.technologies.map(
                ({ technology, category, scope, evidence }) =>
                  `  ${technology} (${category}, ${escapeDisplay(scope)}) — declared in ${escapeDisplay(evidence.source)} ${evidence.section} as ${evidence.dependency}`,
              ),
              `Evidence: ${result.evidence.length} dependency declaration(s)`,
              `Warnings: ${result.warningCount}`,
              ...(report
                ? [
                    `Parsed source files: ${report.staticAnalysis?.statistics.parsed ?? "unavailable"}`,
                    graphLine(report),
                    ...diagnosticLines(report),
                    `Pipeline warnings: ${report.warningCount} (retained: ${report.warnings.length})`,
                  ]
                : []),
              `Elapsed: ${durationMs.toFixed(1)} ms`,
              "",
            ].join("\n"),
          );
        if (status !== "completed") {
          exitCode = 1;
          if (report) reportError(report, output);
          else output.writeErr(`error: Repository analysis was ${status}.\n`);
        }
      },
    );

  for (const name of ["graph", "diagnose"] as const) {
    const command = program.command(name);
    if (name === "diagnose")
      command.option(
        "--fail-on-policy",
        "exit 1 for a configured package policy violation or invalid policy",
      );
    command
      .description(
        name === "graph"
          ? "Inspect the repository dependency graph."
          : "Report architecture findings.",
      )
      .argument("<repository-path>", "path to the repository", pathArgument)
      .addOption(formatOption())
      .action(
        async (
          path: string,
          {
            format,
            failOnPolicy,
          }: { format?: "text" | "json"; failOnPolicy?: boolean },
        ) => {
          const report = await scanRepository(path, signal ? { signal } : {});
          if (format === "json") {
            const { schemaVersion, status, stages, warnings } = report;
            const data =
              name === "graph"
                ? { graph: report.graph }
                : {
                    diagnostics: report.diagnostics,
                    ...(report.system
                      ? { systemFindings: report.system.findings }
                      : {}),
                  };
            output.writeOut(
              escapeDisplay(
                JSON.stringify({
                  schemaVersion,
                  status,
                  stages,
                  warnings,
                  ...data,
                }),
              ) + "\n",
            );
          } else if (report.profile) {
            const lines =
              name === "graph"
                ? [graphLine(report)]
                : [
                    ...diagnosticLines(report),
                    ...(report.system?.findings.map(
                      (finding) =>
                        `  [${finding.severity}/${finding.certainty}] ${finding.title}`,
                    ) ?? []),
                  ];
            output.writeOut(
              [
                `Repository: ${escapeDisplay(report.profile.root)}`,
                `Status: ${report.status}`,
                ...lines,
                `Elapsed: ${report.durationMs.toFixed(1)} ms`,
                "",
              ].join("\n"),
            );
          }
          if (report.status !== "completed") {
            exitCode = 1;
            reportError(report, output);
          }
          if (
            failOnPolicy &&
            (report.system?.findings.some(
              ({ ruleId }) => ruleId === "policy-forbidden-package-dependency",
            ) ||
              report.system?.warnings.includes("POLICY_UNSUPPORTED"))
          )
            exitCode = 1;
        },
      );
  }

  workflows(
    program,
    output,
    () => {
      exitCode = 1;
    },
    signal,
  );
  try {
    await program.parseAsync(args.length === 0 ? ["--help"] : [...args], {
      from: "user",
    });
    return exitCode;
  } catch (error) {
    if (error instanceof CommanderError) {
      if (error.exitCode === 0) return 0;
      return 2;
    }
    if (error instanceof DiscoveryError) {
      output.writeErr(`error: ${error.message}\n`);
      return 1;
    }
    output.writeErr("error: StackSentry could not complete the command.\n");
    return 1;
  }
}
