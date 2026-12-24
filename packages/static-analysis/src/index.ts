import ts from "typescript";
import { loadAliases, makeResolver, supportedSource } from "./resolution.js";
import { extract } from "./extract.js";
import { fingerprintSource } from "./extraction-cache.js";
import type {
  CacheLookup,
  IncrementalStatistics,
  SourceObservations,
  StaticAnalysisInput,
  StaticAnalysisResult,
} from "./types.js";

export { expressRoutes, matchesPath } from "./routes.js";
export type * from "./types.js";
export { ExtractionCache } from "./extraction-cache.js";

const FILE_LIMIT = 2_000;
const BYTE_LIMIT = 512 * 1024;
const NODE_LIMIT = 100_000;
const TOTAL_NODE_LIMIT = 1_000_000;
const EVIDENCE_LIMIT = 50_000;

function collectNodes(
  source: ts.SourceFile,
  limit: number,
  signal?: AbortSignal,
): ts.Node[] | null {
  const pending: ts.Node[] = [source];
  const nodes: ts.Node[] = [];
  while (pending.length > 0) {
    if (signal?.aborted || nodes.length >= limit) return null;
    const node = pending.pop();
    if (!node) break;
    nodes.push(node);
    const children: ts.Node[] = [];
    ts.forEachChild(node, (child) => {
      children.push(child);
    });
    for (const child of children.reverse()) pending.push(child);
    if (pending.length + nodes.length > limit) return null;
  }
  return nodes;
}

function parseSource(
  path: string,
  text: string,
  budget: number,
  signal?: AbortSignal,
  stats?: IncrementalStatistics,
):
  | { status: "ok"; nodes: number; observations: SourceObservations }
  | { status: "syntax" | "limit" } {
  const extension = path.slice(path.lastIndexOf(".")).toLowerCase();
  const kind =
    extension === ".tsx"
      ? ts.ScriptKind.TSX
      : extension === ".jsx"
        ? ts.ScriptKind.JSX
        : [".js", ".mjs", ".cjs"].includes(extension)
          ? ts.ScriptKind.JS
          : ts.ScriptKind.TS;
  let source: ts.SourceFile;
  const started = performance.now();
  try {
    source = ts.createSourceFile(
      path,
      text,
      ts.ScriptTarget.Latest,
      true,
      kind,
    );
  } catch {
    return { status: "syntax" };
  }
  if (stats) stats.astMs += performance.now() - started;
  if (
    !("parseDiagnostics" in source) ||
    !Array.isArray(source.parseDiagnostics) ||
    source.parseDiagnostics.length > 0
  )
    return { status: "syntax" };
  const extractAt = performance.now();
  const nodes = collectNodes(source, budget, signal);
  if (!nodes) return { status: "limit" };
  const observations = extract(source, nodes);
  if (stats) stats.extractionMs += performance.now() - extractAt;
  return { status: "ok", nodes: nodes.length, observations };
}

export async function analyzeSources(
  input: StaticAnalysisInput,
): Promise<StaticAnalysisResult> {
  const inventory = new Set(input.inventory);
  const files = [...new Set(input.files)]
    .filter((file) => inventory.has(file) && supportedSource(file))
    .sort();
  const result: StaticAnalysisResult = {
    schemaVersion: 1,
    status: input.inventoryStatus,
    modules: [],
    warnings: [],
    statistics: {
      candidates: files.length,
      parsed: 0,
      nodes: 0,
      evidence: 0,
      warningCount: 0,
    },
  };
  const incremental = input.incremental;
  const stats: IncrementalStatistics | undefined = incremental
    ? {
        newlyParsed: 0,
        reused: 0,
        removedFromInventory: 0,
        misses: { missing: 0, changed: 0, incompatible: 0 },
        fingerprintMs: 0,
        lookupMs: 0,
        validationMs: 0,
        parseMs: 0,
        readMs: 0,
        astMs: 0,
        extractionMs: 0,
        resolutionMs: 0,
        cacheWriteMs: 0,
      }
    : undefined;
  if (stats) result.incremental = stats;
  const warn = (
    code: StaticAnalysisResult["warnings"][number]["code"],
    file?: string,
  ) => {
    result.status = "partial";
    result.statistics.warningCount++;
    if (result.warnings.length < 100)
      result.warnings.push(file ? { code, file } : { code });
  };
  if (input.signal?.aborted || input.inventoryStatus === "cancelled") {
    return { ...result, status: "cancelled" };
  }

  const { aliases, unsupported } = await loadAliases(input, inventory);
  if (unsupported) warn("CONFIG_UNSUPPORTED", "tsconfig.json");
  const resolve = makeResolver(input, inventory, aliases);
  if (
    stats &&
    incremental &&
    input.inventoryStatus === "completed" &&
    !input.signal?.aborted
  )
    stats.removedFromInventory = incremental.cache.removeMissing(
      incremental.repository,
      new Set(files),
    );
  if (files.length > FILE_LIMIT) warn("SOURCE_LIMIT");
  for (const path of files.slice(0, FILE_LIMIT)) {
    if (input.signal?.aborted) break;
    const readAt = performance.now();
    const read = await input.read(path, BYTE_LIMIT, input.signal);
    if (stats) stats.readMs += performance.now() - readAt;
    if (read.status === "cancelled") return { ...result, status: "cancelled" };
    if (read.status !== "ok") {
      warn(read.status === "too-large" ? "SOURCE_LIMIT" : "SOURCE_READ", path);
      continue;
    }
    const budget = Math.min(
      NODE_LIMIT,
      TOTAL_NODE_LIMIT - result.statistics.nodes,
    );
    let hash: string | undefined;
    let cached: CacheLookup | undefined;
    if (incremental && stats) {
      const fingerprintStart = performance.now();
      hash = fingerprintSource(read.text);
      stats.fingerprintMs += performance.now() - fingerprintStart;
      const lookupStart = performance.now();
      if (!incremental.refresh)
        cached = incremental.cache.lookup(incremental.repository, path, hash);
      stats.lookupMs += performance.now() - lookupStart;
      stats.validationMs += cached?.validationMs ?? 0;
      if (cached && cached.reason !== "hit") stats.misses[cached.reason]++;
    }
    const parseStart = performance.now();
    const parsed =
      cached?.reason === "hit"
        ? { ...cached, status: "ok" as const }
        : parseSource(path, read.text, budget, input.signal, stats);
    if (stats && cached?.reason !== "hit")
      stats.parseMs += performance.now() - parseStart;
    if (parsed.status === "syntax") {
      warn("SOURCE_SYNTAX", path);
      continue;
    }
    if (parsed.status !== "ok" || parsed.nodes > budget) {
      if (input.signal?.aborted) break;
      // A rejected tree may have consumed the entire remaining traversal budget.
      result.statistics.nodes += budget;
      warn("SOURCE_LIMIT", path);
      if (result.statistics.nodes >= TOTAL_NODE_LIMIT) break;
      continue;
    }
    result.statistics.nodes += parsed.nodes;
    const module = parsed.observations;
    const count =
      module.imports.reduce((sum, i) => sum + i.bindings.length, 0) +
      module.imports.length +
      module.exports.length +
      module.declarations.length +
      module.server.length +
      module.clients.length +
      (module.uses?.length ?? 0) +
      (module.database?.length ?? 0) +
      module.configuration.length;
    if (result.statistics.evidence + count > EVIDENCE_LIMIT) {
      warn("SOURCE_LIMIT", path);
      break;
    }
    result.statistics.evidence += count;
    result.statistics.parsed++;
    if (stats && incremental && hash !== undefined) {
      if (cached?.reason === "hit") stats.reused++;
      else {
        stats.newlyParsed++;
        const writeAt = performance.now();
        incremental.cache.remember(
          incremental.repository,
          path,
          hash,
          parsed.nodes,
          module,
        );
        stats.cacheWriteMs += performance.now() - writeAt;
      }
    }
    const resolveAt = performance.now();
    result.modules.push({
      ...module,
      imports: module.imports.map((entry) => ({
        ...entry,
        resolution: resolve(path, entry.specifier, entry.kind),
      })),
    });
    if (stats) stats.resolutionMs += performance.now() - resolveAt;
  }
  if (input.signal?.aborted) result.status = "cancelled";
  return result;
}
