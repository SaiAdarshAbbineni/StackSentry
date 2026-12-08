import { ArchitectureGraph } from "@stacksentry/graph";
import type { GraphSnapshot } from "@stacksentry/graph";
import type { ScanSnapshot } from "@stacksentry/storage";
import { ApiError } from "./security.js";

export function restoreGraph(snapshot: ScanSnapshot): ArchitectureGraph {
  if (!snapshot.graph)
    throw new ApiError(404, "GRAPH_UNAVAILABLE", "This scan has no graph.");
  // The worker projects typed graph data and storage validates its reference integrity.
  // The graph constructor revalidates kinds, endpoints, and evidence before indexing.
  const stored = snapshot.graph as unknown as Omit<GraphSnapshot, "evidence">;
  const evidence = snapshot.evidence as unknown as GraphSnapshot["evidence"];
  return new ArchitectureGraph({ ...stored, evidence });
}
