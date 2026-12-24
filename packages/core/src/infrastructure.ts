import type { Capture } from "./safe-reader.js";
import { Composer, isMap, isScalar, isSeq, LineCounter, Parser } from "yaml";
import { isIP } from "node:net";
import { posix } from "node:path";
import { isSensitiveName } from "@stacksentry/discovery";
import { readRepositoryText } from "./safe-reader.js";

export interface Position {
  file: string;
  line: number;
  column: number;
}
export interface PublishedPort {
  target: number;
  published?: number;
  host?: string;
  protocol: "tcp" | "udp";
  position: Position;
}
export interface ComposeService {
  name: string;
  position: Position;
  image?: string;
  build?: { local: boolean; dockerfile?: string; context?: string };
  ports: PublishedPort[];
  dependsOn: { name: string; position: Position; optional?: true }[];
  networks: string[];
  volumes: number;
  environment: string[];
  environmentFiles: number;
  healthcheck: boolean;
  profiles: string[];
  isolationUnknown: boolean;
  networkMode?: "bridge" | "host" | "unknown";
  networkAliases?: { network: string; alias: string }[];
  startupOverride?: true;
}
export interface Deployment {
  environmentOnly?: true;
  file: string;
  complete: boolean;
  services: ComposeService[];
  networks: string[];
  volumes: string[];
}
export interface DockerStage {
  position: Position;
  name?: string;
  image?: string;
  workdirs: string[];
  exposed: { port: number; protocol: "tcp" | "udp"; position: Position }[];
  copies: { position: Position; from?: string; sources: number }[];
  variableNames: string[];
  entrypoint: boolean;
  command: boolean;
}
export interface Infrastructure {
  deployments: Deployment[];
  dockerfiles: { file: string; stages: DockerStage[] }[];
  warnings: { code: string; file: string }[];
  durationMs: number;
}

const composeFile = /^(?:docker-)?compose(?:\.[\w-]+)?\.ya?ml$/iu;
const dockerfile = /^(?:dockerfile(?:\.[\w-]+)?|[\w-]+\.dockerfile)$/iu;
const permittedName = /^[a-z\d][a-z\d_.-]{0,79}$/iu;
const variableName = /^[a-z_][a-z_\d]{0,63}$/iu;
const imageName =
  /^(?=.{1,160}$)[a-z\d][a-z\d./_-]*(?::[a-z\d_.-]+)?(?:@sha256:[a-f\d]{64})?$/iu;

function safeImage(value: unknown): string | undefined {
  return typeof value === "string" &&
    imageName.test(value) &&
    !/(?:sk-(?:proj-)?[\w-]{12,}|ghp_\w{20,}|akia[a-z\d]{16})/iu.test(value)
    ? value
    : undefined;
}
function name(value: unknown): string | undefined {
  return typeof value === "string" && permittedName.test(value)
    ? value
    : undefined;
}
function port(value: unknown): number | undefined {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || !/^\d{1,5}$/u.test(value))
  )
    return;
  const numeric = Number(value);
  return Number.isInteger(numeric) && numeric > 0 && numeric <= 65_535
    ? numeric
    : undefined;
}
function value(node: unknown): unknown {
  return isScalar(node) ? node.value : undefined;
}
function field(node: unknown, key: string): unknown {
  return isMap(node) ? node.get(key, true) : undefined;
}
function keys(node: unknown): string[] {
  const entries = isMap(node)
    ? node.items.map(({ key }) => value(key))
    : isSeq(node)
      ? node.items.map(value)
      : [];
  return [...new Set(entries.flatMap((entry) => name(entry) ?? []))].sort();
}

function boundedDocument(text: string, lines: LineCounter): unknown {
  const tokens = [...new Parser(lines.addNewLine).parse(text)];
  if (tokens.filter((token) => token.type === "document").length !== 1) return;
  const pending: { node: unknown; depth: number }[] = tokens.map((node) => ({
    node,
    depth: 0,
  }));
  let count = 0;
  while (pending.length) {
    const item = pending.pop();
    if (!item || item.node === null || typeof item.node !== "object") continue;
    if (++count > 12_000 || item.depth > 36) return;
    const token = item.node as Record<string, unknown>;
    if (
      ["alias", "anchor", "tag", "directive", "error"].includes(
        String(token.type),
      ) ||
      token.source === "<<"
    )
      return;
    for (const child of Object.values(token)) {
      if (child !== null && typeof child === "object")
        pending.push({ node: child, depth: item.depth + 1 });
    }
  }
  const result = [
    ...new Composer({
      strict: true,
      uniqueKeys: true,
      merge: false,
      version: "1.2",
    }).compose(tokens),
  ][0];
  if (
    !result ||
    result.errors.length ||
    result.warnings.length ||
    !isMap(result.contents)
  )
    return;
  return result.contents;
}

function parsePort(
  node: unknown,
  position: Position,
): PublishedPort | undefined {
  let targetRaw: unknown;
  let publishedRaw: unknown;
  let hostRaw: unknown;
  let protocolRaw: unknown;
  if (isMap(node)) {
    if (
      node.items.some(
        ({ key }) =>
          !["target", "published", "host_ip", "protocol", "name"].includes(
            String(value(key)),
          ),
      )
    )
      return;
    targetRaw = value(field(node, "target"));
    publishedRaw = value(field(node, "published"));
    hostRaw = value(field(node, "host_ip"));
    protocolRaw = value(field(node, "protocol"));
  } else {
    const literal = value(node);
    if (typeof literal !== "string" && typeof literal !== "number") return;
    const matched =
      /^(?:(?:(\d{1,3}(?:\.\d{1,3}){3}):)?(\d{1,5}):)?(\d{1,5})(?:\/(tcp|udp))?$/u.exec(
        String(literal),
      );
    if (!matched) return;
    [, hostRaw, publishedRaw, targetRaw, protocolRaw] = matched;
  }
  const target = port(targetRaw);
  const published = port(publishedRaw);
  const protocol = protocolRaw ?? "tcp";
  if (
    !target ||
    (publishedRaw !== undefined && !published) ||
    (protocol !== "tcp" && protocol !== "udp") ||
    (hostRaw !== undefined &&
      (typeof hostRaw !== "string" || isIP(hostRaw) !== 4))
  )
    return;
  return {
    target,
    protocol,
    position,
    ...(published ? { published } : {}),
    ...(typeof hostRaw === "string" ? { host: hostRaw } : {}),
  };
}

function localDockerfile(
  file: string,
  context: unknown,
  instruction: unknown,
): string | undefined {
  const from = typeof context === "string" ? context : ".";
  const target = typeof instruction === "string" ? instruction : "Dockerfile";
  if (
    !/^[a-z\d_./-]{1,180}$/iu.test(from) ||
    !/^[a-z\d_./-]{1,180}$/iu.test(target) ||
    from.startsWith("/") ||
    target.startsWith("/") ||
    from.split("/").some((part) => part === ".." || isSensitiveName(part)) ||
    target.split("/").some((part) => part === ".." || isSensitiveName(part)) ||
    !dockerfile.test(posix.basename(target))
  )
    return;
  return posix.join(posix.dirname(file), from, target);
}

export function parseCompose(
  file: string,
  text: string,
): Deployment | undefined {
  if (Buffer.byteLength(text) > 64 * 1024) return;
  try {
    const lines = new LineCounter();
    const root = boundedDocument(text, lines);
    const map = field(root, "services");
    if (!isMap(map)) return;
    const at = (node: unknown, fallback = 0): Position => {
      const range =
        node && typeof node === "object" && "range" in node
          ? node.range
          : undefined;
      const offset: unknown = Array.isArray(range)
        ? (range as unknown[])[0]
        : undefined;
      const position = lines.linePos(
        typeof offset === "number" ? offset : fallback,
      );
      return { file, line: position.line, column: position.col };
    };
    let complete =
      map.items.length <= 64 && field(root, "include") === undefined;
    let environmentOnly =
      isMap(root) && root.items.length === 1 && map.items.length > 0;
    const services: ComposeService[] = [];
    for (const { key, value: service } of map.items.slice(0, 64)) {
      const label = name(value(key));
      if (!label || !isMap(service)) {
        complete = false;
        continue;
      }
      const image = safeImage(value(field(service, "image")));
      const ports = field(service, "ports");
      const dependencies = field(service, "depends_on");
      const dependencyNodes: unknown[] = isMap(dependencies)
        ? dependencies.items.map((item) => item.key)
        : isSeq(dependencies)
          ? dependencies.items
          : [];
      const environment = field(service, "environment");
      if (
        service.items.length !== 1 ||
        !isMap(environment) ||
        !environment.items.length ||
        !environment.items.every(({ key, value: item }) => {
          const label = value(key);
          return (
            typeof label === "string" &&
            variableName.test(label) &&
            isScalar(item) &&
            value(item) !== null
          );
        })
      )
        environmentOnly = false;
      const environmentNames: unknown[] = isMap(environment)
        ? environment.items.map(({ key }) => value(key))
        : isSeq(environment)
          ? environment.items.map((node) => {
              const entry = value(node);
              return typeof entry === "string"
                ? entry.split("=", 1)[0]
                : undefined;
            })
          : [];
      const build = field(service, "build");
      const context = isMap(build)
        ? value(field(build, "context"))
        : value(build);
      const target =
        build !== undefined &&
        (typeof context === "string" || isMap(build)) &&
        !field(build, "dockerfile_inline")
          ? localDockerfile(file, context, value(field(build, "dockerfile")))
          : undefined;
      const published = isSeq(ports)
        ? ports.items
            .slice(0, 64)
            .flatMap((item) => parsePort(item, at(item)) ?? [])
        : [];
      if (
        field(service, "extends") !== undefined ||
        (dependencies !== undefined &&
          !isMap(dependencies) &&
          !isSeq(dependencies)) ||
        (ports !== undefined &&
          (!isSeq(ports) || published.length !== ports.items.length)) ||
        dependencyNodes.length > 64 ||
        environmentNames.length > 64
      )
        complete = false;
      const envFiles = field(service, "env_file");
      const mounts = field(service, "volumes");
      const networkField = field(service, "networks");
      const networkNames = keys(networkField);
      const mode = field(service, "network_mode");
      const aliases: NonNullable<ComposeService["networkAliases"]> = [];
      let safeNetworks =
        networkField === undefined ||
        ((isSeq(networkField) || isMap(networkField)) &&
          networkNames.length === networkField.items.length &&
          networkNames.length > 0 &&
          networkNames.length <= 64);
      if (isMap(networkField)) {
        for (const { key, value: settings } of networkField.items.slice(
          0,
          64,
        )) {
          const network = name(value(key));
          if (settings === null || value(settings) === null) continue;
          const aliasesField = field(settings, "aliases");
          const declared = keys(aliasesField);
          if (
            !network ||
            !isMap(settings) ||
            settings.items.some(({ key }) => value(key) !== "aliases") ||
            (aliasesField !== undefined &&
              (!isSeq(aliasesField) ||
                declared.length !== aliasesField.items.length ||
                declared.length > 32))
          ) {
            safeNetworks = false;
            continue;
          }
          for (const alias of declared)
            if (aliases.length < 64) aliases.push({ network, alias });
            else safeNetworks = false;
        }
      }
      const networkDeclarations = field(root, "networks");
      const effectiveNames =
        networkField === undefined ? ["default"] : networkNames;
      for (const network of effectiveNames) {
        const definition = field(networkDeclarations, network);
        if (definition === undefined && network === "default") continue;
        if (value(definition) === null) continue;
        if (
          !isMap(definition) ||
          definition.items.some(({ key }) => value(key) !== "driver") ||
          (field(definition, "driver") !== undefined &&
            value(field(definition, "driver")) !== "bridge")
        )
          safeNetworks = false;
      }
      services.push({
        name: label,
        position: at(key),
        ...(image ? { image } : {}),
        ...(build !== undefined
          ? {
              build: {
                local: !!target,
                ...(target
                  ? {
                      dockerfile: target,
                      context: posix.join(
                        posix.dirname(file),
                        typeof context === "string" ? context : ".",
                      ),
                    }
                  : {}),
              },
            }
          : {}),
        ports: published,
        dependsOn: dependencyNodes.slice(0, 64).flatMap((item) => {
          const dependency = name(value(item));
          if (!dependency) {
            complete = false;
            return [];
          }
          const required = value(
            field(field(dependencies, dependency), "required"),
          );
          if (required !== undefined && typeof required !== "boolean")
            complete = false;
          return [
            {
              name: dependency,
              position: at(item),
              ...(required === false ? { optional: true as const } : {}),
            },
          ];
        }),
        networks: networkNames.slice(0, 64),
        networkMode:
          value(mode) === "host"
            ? "host"
            : mode === undefined &&
                safeNetworks &&
                [
                  "dns",
                  "dns_opt",
                  "dns_search",
                  "extra_hosts",
                  "links",
                  "external_links",
                ].every((key) => field(service, key) === undefined)
              ? "bridge"
              : "unknown",
        ...(aliases.length ? { networkAliases: aliases } : {}),
        ...(field(service, "entrypoint") !== undefined ||
        field(service, "command") !== undefined
          ? { startupOverride: true as const }
          : {}),
        volumes: isSeq(mounts) ? Math.min(mounts.items.length, 64) : 0,
        environment: [
          ...new Set(
            environmentNames.filter(
              (entry): entry is string =>
                typeof entry === "string" && variableName.test(entry),
            ),
          ),
        ]
          .slice(0, 64)
          .sort(),
        environmentFiles: isSeq(envFiles)
          ? Math.min(envFiles.items.length, 64)
          : envFiles === undefined
            ? 0
            : 1,
        healthcheck: field(service, "healthcheck") !== undefined,
        profiles: keys(field(service, "profiles")).slice(0, 64),
        isolationUnknown:
          field(service, "network_mode") !== undefined ||
          field(service, "deploy") !== undefined ||
          field(service, "profiles") !== undefined,
      });
    }
    return {
      file,
      complete,
      ...(complete && environmentOnly
        ? { environmentOnly: true as const }
        : {}),
      services,
      networks: keys(field(root, "networks")).slice(0, 64),
      volumes: keys(field(root, "volumes")).slice(0, 64),
    };
  } catch {
    return;
  }
}

export function parseDockerfile(
  file: string,
  text: string,
): DockerStage[] | undefined {
  if (Buffer.byteLength(text) > 64 * 1024) return;
  const stages: DockerStage[] = [];
  let stage: DockerStage | undefined;
  const lines = text.split(/\r?\n/u);
  if (
    lines.length > 2048 ||
    lines.some(
      (line) => /\s*<<[-\s\w'"]/u.test(line) || /^\s*#\s*escape=/iu.test(line),
    )
  )
    return;
  let continuation = false;
  for (const [index, raw] of lines.entries()) {
    const previous = continuation;
    continuation = /\\\s*$/u.test(raw);
    if (continuation || previous) continue;
    const line = /^(\s*)([A-Z]+)\s+(.+)$/iu.exec(raw);
    if (!line?.[2] || !line[3]) continue;
    const position = {
      file,
      line: index + 1,
      column: (line[1]?.length ?? 0) + 1,
    };
    const args = line[3].trim();
    const op = line[2].toUpperCase();
    if (op === "FROM") {
      const fields =
        /^(?:--platform=[^\s]+\s+)?(\S+)(?:\s+AS\s+(\S+))?$/iu.exec(args);
      if (!fields || stages.length >= 32) return;
      const alias = name(fields[2]);
      const image = safeImage(fields[1]);
      stage = {
        position,
        ...(alias ? { name: alias } : {}),
        ...(image ? { image } : {}),
        workdirs: [],
        exposed: [],
        copies: [],
        variableNames: [],
        entrypoint: false,
        command: false,
      };
      stages.push(stage);
    } else if (stage) {
      if (
        op === "WORKDIR" &&
        /^[\w./-]{1,160}$/u.test(args) &&
        !args.split("/").some(isSensitiveName) &&
        stage.workdirs.length < 32
      )
        stage.workdirs.push(args);
      if (op === "EXPOSE")
        for (const token of args.split(/\s+/u).slice(0, 32)) {
          const [rawPort, protocol = "tcp", ...remainder] = token.split("/");
          const exposed = port(rawPort);
          if (
            exposed &&
            !remainder.length &&
            (protocol === "tcp" || protocol === "udp") &&
            stage.exposed.length < 64
          )
            stage.exposed.push({ port: exposed, protocol, position });
        }
      if (op === "ARG" || op === "ENV") {
        const variable = /^[a-z_][a-z_\d]{0,63}(?=\s|=|$)/iu.exec(args)?.[0];
        if (
          variable &&
          !stage.variableNames.includes(variable) &&
          stage.variableNames.length < 64
        )
          stage.variableNames.push(variable);
      }
      if (op === "COPY" && stage.copies.length < 64) {
        const source = /^--from=([a-z\d_.-]{1,80})\s+(.+)$/iu.exec(args);
        const paths = source?.[2] ?? args;
        if (/^[\w./* -]+$/u.test(paths))
          stage.copies.push({
            position,
            ...(source?.[1] ? { from: source[1] } : {}),
            sources: Math.max(0, paths.trim().split(/\s+/u).length - 1),
          });
      }
      if (op === "ENTRYPOINT") stage.entrypoint = true;
      if (op === "CMD") stage.command = true;
    }
  }
  return stages.length ? stages : undefined;
}

export async function analyzeInfrastructure(
  root: string,
  paths: readonly string[],
  signal?: AbortSignal,
  capture?: Capture,
): Promise<Infrastructure> {
  const started = performance.now();
  const report: Infrastructure = {
    deployments: [],
    dockerfiles: [],
    warnings: [],
    durationMs: 0,
  };
  const candidates = paths
    .filter(
      (file) =>
        composeFile.test(posix.basename(file)) ||
        dockerfile.test(posix.basename(file)),
    )
    .sort();
  if (candidates.length > 32)
    report.warnings.push({ code: "INFRA_FILE_LIMIT", file: "." });
  for (const file of candidates.slice(0, 32)) {
    if (signal?.aborted) break;
    const read = await readRepositoryText(
      root,
      file,
      64 * 1024,
      signal,
      capture,
    );
    if (read.status !== "ok") {
      report.warnings.push({ code: "INFRA_READ_UNAVAILABLE", file });
      continue;
    }
    if (composeFile.test(posix.basename(file))) {
      const parsed = parseCompose(file, read.text);
      if (parsed) report.deployments.push(parsed);
      if (!parsed?.complete)
        report.warnings.push({ code: "COMPOSE_PARTIAL_OR_UNSUPPORTED", file });
    } else {
      const stages = parseDockerfile(file, read.text);
      if (stages) report.dockerfiles.push({ file, stages });
      else report.warnings.push({ code: "DOCKERFILE_UNSUPPORTED", file });
    }
  }
  report.durationMs = performance.now() - started;
  return report;
}
