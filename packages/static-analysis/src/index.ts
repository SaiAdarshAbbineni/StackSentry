import ts from "typescript";
import { loadAliases, makeResolver, supportedSource } from "./resolution.js";
import { extract } from "./extract.js";
import type { StaticAnalysisInput, StaticAnalysisResult } from "./types.js";

export type * from "./types.js";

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

  const { aliases, unsupported } = await loadAliases(
    input,
    inventory.has("tsconfig.json"),
  );
  if (unsupported) warn("CONFIG_UNSUPPORTED", "tsconfig.json");
  const resolve = makeResolver(input, inventory, aliases);
  if (files.length > FILE_LIMIT) warn("SOURCE_LIMIT");
  for (const path of files.slice(0, FILE_LIMIT)) {
    if (input.signal?.aborted) break;
    const read = await input.read(path, BYTE_LIMIT, input.signal);
    if (read.status === "cancelled") return { ...result, status: "cancelled" };
    if (read.status !== "ok") {
      warn(read.status === "too-large" ? "SOURCE_LIMIT" : "SOURCE_READ", path);
      continue;
    }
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
    try {
      source = ts.createSourceFile(
        path,
        read.text,
        ts.ScriptTarget.Latest,
        true,
        kind,
      );
    } catch {
      warn("SOURCE_SYNTAX", path);
      continue;
    }
    if (
      !("parseDiagnostics" in source) ||
      !Array.isArray(source.parseDiagnostics) ||
      source.parseDiagnostics.length > 0
    ) {
      warn("SOURCE_SYNTAX", path);
      continue;
    }
    const budget = Math.min(
      NODE_LIMIT,
      TOTAL_NODE_LIMIT - result.statistics.nodes,
    );
    const nodes = collectNodes(source, budget, input.signal);
    if (!nodes) {
      if (input.signal?.aborted) break;
      // A rejected tree may have consumed the entire remaining traversal budget.
      result.statistics.nodes += budget;
      warn("SOURCE_LIMIT", path);
      if (result.statistics.nodes >= TOTAL_NODE_LIMIT) break;
      continue;
    }
    result.statistics.nodes += nodes.length;
    const module = extract(source, nodes, resolve);
    const count =
      module.imports.length +
      module.exports.length +
      module.declarations.length +
      module.server.length +
      module.clients.length +
      module.configuration.length;
    if (result.statistics.evidence + count > EVIDENCE_LIMIT) {
      warn("SOURCE_LIMIT", path);
      break;
    }
    result.statistics.evidence += count;
    result.statistics.parsed++;
    result.modules.push(module);
  }
  if (input.signal?.aborted) result.status = "cancelled";
  return result;
}
