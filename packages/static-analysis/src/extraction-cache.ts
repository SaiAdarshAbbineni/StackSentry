import { createHash } from "node:crypto";
import ts from "typescript";
import type {
  CacheLookup,
  SourceObservationCache,
  SourceObservations,
} from "./types.js";

// Change the semantics revision when parser options or extraction behavior changes.
const schema = 1;
const semantics = 1;
const compatibility = JSON.stringify([schema, semantics, ts.version, "Latest"]);

export function fingerprintSource(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

interface Entry {
  repository: string;
  path: string;
  version: string;
  hash: string;
  bytes: number;
  nodes: number;
  observations: SourceObservations;
}

export class ExtractionCache implements SourceObservationCache {
  readonly #entries = new Map<string, Entry>();
  readonly #maxEntries: number;
  readonly #maxBytes: number;
  #bytes = 0;

  constructor(options: { maxEntries?: number; maxBytes?: number } = {}) {
    this.#maxEntries = options.maxEntries ?? 2000;
    this.#maxBytes = options.maxBytes ?? 16 * 1024 * 1024;
    if (
      !Number.isSafeInteger(this.#maxEntries) ||
      this.#maxEntries < 1 ||
      this.#maxEntries > 8000 ||
      !Number.isSafeInteger(this.#maxBytes) ||
      this.#maxBytes < 1 ||
      this.#maxBytes > 64 * 1024 * 1024
    )
      throw new RangeError("Invalid extraction cache limits.");
  }

  lookup(repository: string, path: string, hash: string): CacheLookup {
    const key = JSON.stringify([repository, path]);
    const entry = this.#entries.get(key);
    if (!entry) return { reason: "missing" };
    const validationStart = performance.now();
    const reason =
      entry.version !== compatibility
        ? "incompatible"
        : entry.hash !== hash
          ? "changed"
          : "hit";
    const validationMs = performance.now() - validationStart;
    if (reason !== "hit") {
      this.#delete(key, entry);
      return { reason, validationMs };
    }
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    return {
      reason: "hit",
      validationMs,
      nodes: entry.nodes,
      observations: structuredClone(entry.observations),
    };
  }

  remember(
    repository: string,
    path: string,
    hash: string,
    nodes: number,
    observations: SourceObservations,
  ): void {
    const key = JSON.stringify([repository, path]);
    const bytes =
      Buffer.byteLength(key) +
      Buffer.byteLength(JSON.stringify(observations)) +
      compatibility.length +
      hash.length;
    if (bytes > this.#maxBytes) return;
    const old = this.#entries.get(key);
    if (old) this.#delete(key, old);
    while (
      this.#entries.size >= this.#maxEntries ||
      this.#bytes + bytes > this.#maxBytes
    ) {
      const oldest = this.#entries.entries().next();
      if (oldest.done) break;
      this.#delete(...oldest.value);
    }
    this.#entries.set(key, {
      repository,
      path,
      nodes,
      hash,
      bytes,
      version: compatibility,
      observations: structuredClone(observations),
    });
    this.#bytes += bytes;
  }

  removeMissing(repository: string, current: ReadonlySet<string>): number {
    let removed = 0;
    for (const [key, entry] of this.#entries) {
      if (entry.repository === repository && !current.has(entry.path)) {
        this.#delete(key, entry);
        removed++;
      }
    }
    return removed;
  }

  clear(): void {
    this.#entries.clear();
    this.#bytes = 0;
  }

  #delete(key: string, entry: Entry): void {
    this.#entries.delete(key);
    this.#bytes -= entry.bytes;
  }
}
