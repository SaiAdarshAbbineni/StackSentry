import type { Advanced } from "./advanced.js";
import type { Infrastructure, Position } from "./infrastructure.js";

export type SystemKind =
  | "EXPORTED_SYMBOL"
  | "DATABASE_MODEL"
  | "SYSTEM"
  | "APPLICATION"
  | "DEPLOYMENT"
  | "SERVICE"
  | "CONTAINER_STAGE"
  | "PACKAGE"
  | "MODULE"
  | "SOURCE_FILE"
  | "DECLARATION"
  | "API_ENDPOINT"
  | "HTTP_CLIENT_REFERENCE"
  | "CONFIGURATION_REFERENCE"
  | "EXTERNAL_DEPENDENCY";
export interface SystemEntity {
  id: string;
  kind: SystemKind;
  label: string;
  parent: string | null;
  observation: "static" | "declared" | "derived";
  graphId?: string;
  evidence: string[];
}
export interface SystemRelationship {
  id: string;
  kind:
    | "IMPORTS_TYPE"
    | "IMPORTS_SYMBOL"
    | "CALLS_SYMBOL"
    | "DECLARES_MODEL"
    | "REFERENCES_MODEL"
    | "ACCESSES_MODEL"
    | "CONTAINS"
    | "DEPENDS_ON"
    | "BUILDS_FROM"
    | "COMMUNICATES_WITH"
    | "HOSTS";
  from: string;
  to: string;
  certainty: "declared" | "derived" | "potential";
  evidence: string[];
  count: number;
  evidenceTruncated?: true;
}
export interface SystemFinding {
  portFacts?: {
    publishedHost?: number;
    containerTarget: number;
    applicationListener: number;
  };
  clientScope?: "internal-service-hostname" | "external-client-origin";
  id: string;
  ruleId: string;
  ruleVersion: 1;
  severity: "warning" | "error" | "info";
  certainty: "supported" | "advisory";
  title: string;
  investigation: string;
  entities: string[];
  evidence: string[];
}
export interface SystemModel {
  advanced?: Advanced;
  schemaVersion: 1;
  status: "completed" | "partial" | "cancelled";
  entities: SystemEntity[];
  relationships: SystemRelationship[];
  findings: SystemFinding[];
  sources: (Position & { id: string })[];
  infrastructure: Infrastructure;
  deployment?: SystemDeployment;
  warnings: string[];
  durationMs: number;
}

export interface SystemDeployment {
  file: string;
  status: "standalone" | "incomplete" | "unavailable";
  evidence: string[];
  services: {
    id: string;
    name: string;
    networkMode: "bridge" | "host" | "unknown";
    networks: string[];
    association: "explicit" | "potential" | "ambiguous" | "unresolved";
    module?: string;
    evidence: string[];
  }[];
}

export const systemKey = (...parts: string[]) => JSON.stringify(parts);
export const locationId = ({ file, line, column }: Position) =>
  systemKey("infra", file, String(line), String(column));
