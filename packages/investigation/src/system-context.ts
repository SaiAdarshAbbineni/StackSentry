import type { ScanSnapshot } from "@stacksentry/storage";
import { record } from "./provider.js";

const guides = {
  "compose-application-target-port-mismatch": [
    "Align the Compose container target port with the cited application listener after confirming which port the application should use.",
    "An intended listener and its Compose target use different ports in the stored static analysis.",
    "The Compose mapping would route traffic to the declared application listener.",
    "Changing the published host port would affect host clients. Changing the listener could affect other container clients.",
    "Check the exact entry point and any runtime overrides, then rescan and compare the advisory. Test service reachability in an authorized environment.",
  ],
  "configuration-contract-missing-variable": [
    "Declare the required variable name in the scoped configuration contract or remove the unused reference after reviewing its callers.",
    "A supported source reference is absent from the explicitly enabled contract.",
    "The application and its scoped contract would agree on the required settings.",
    "Changing required configuration may affect other launch environments. Keep values and credentials outside the contract.",
    "Review the intended configuration by environment and rerun the contract check.",
  ],
  "policy-forbidden-package-dependency": [
    "Remove the forbidden dependency or obtain architecture-owner approval for a scoped policy change.",
    "The stored dependency edge matches an explicit forbidden package pair.",
    "The package dependency graph would conform to the agreed boundary.",
    "Refactoring imports can affect dependent packages and public exports.",
    "Inspect direct and transitive dependents, run affected tests, and rescan the package graph.",
  ],
  "compose-undefined-service": [
    "Correct the dependency to the intended service or declare the missing service in the selected standalone file.",
    "A required Compose dependency is absent from the selected supported file.",
    "Compose would be able to resolve the dependency edge in the selected file.",
    "Dependency changes affect startup ordering. Separate health and readiness checks may still be required.",
    "Confirm the expected service name and rescan the same standalone Compose configuration.",
  ],
  "deployment-origin-mismatch": [
    "Align the client origin with the explicit communication contract in the applicable browser or container network.",
    "The stored client and declared destination use incompatible origins within the selected scope.",
    "The scoped client would target the intended destination origin.",
    "Other clients may target a different environment or use an intermediary proxy.",
    "Confirm the execution context and required origin, then rescan and verify the affected client.",
  ],
  "deployment-service-hostname-mismatch": [
    "Align the client hostname with an unambiguous service name or declared alias on the shared network.",
    "The supported client hostname could not be matched to the declared target in the selected network.",
    "The client address would refer to a declared service on the shared network.",
    "Changing an alias may affect other consumers that depend on it.",
    "Confirm the intended service and network membership, rescan, and verify DNS separately in an authorized environment.",
  ],
  "deployment-api-contract-mismatch": [
    "Reconcile the observed client path and HTTP method with the intended direct server route.",
    "The configured closed route contract and the observed caller disagree.",
    "The caller and server would agree on the route and method in the scoped contract.",
    "Changing the public route can affect other callers and compatibility guarantees.",
    "Review other consumers and authorization, run contract tests, and rescan the bound modules.",
  ],
} as const;

const rules = new Set([
  ...Object.keys(guides),
  "governance-forbid-package",
  "governance-allow-package-only",
  "governance-forbid-layer",
  "governance-forbid-service",
  "governance-forbid-cycle",
  "governance-require-endpoint",
  "governance-require-variable",
  "compose-published-port-overlap",
]);

export function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? (value as unknown[]).flatMap((item) => {
        const entry = record(item);
        return entry ? [entry] : [];
      })
    : [];
}

export function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? (value as unknown[]).filter(
        (item): item is string => typeof item === "string",
      )
    : [];
}

function portFacts(raw: unknown) {
  const data = record(raw);
  const port = (n: unknown): n is number =>
    typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 65535;
  if (
    !data ||
    !port(data.applicationListener) ||
    !port(data.containerTarget) ||
    data.applicationListener === data.containerTarget ||
    (data.publishedHost !== undefined && !port(data.publishedHost))
  )
    return;
  const { applicationListener, containerTarget, publishedHost } = data;
  return { applicationListener, containerTarget, publishedHost };
}

export function systemContext(snapshot: ScanSnapshot) {
  const value = record(snapshot.system);
  if (value?.schemaVersion !== 1) return;
  return {
    partial: value.status !== "completed",
    entities: records(value.entities),
    relationships: records(value.relationships),
    findings: records(value.findings).flatMap((item) =>
      typeof item.id === "string" &&
      typeof item.ruleId === "string" &&
      rules.has(item.ruleId)
        ? [
            {
              id: item.id,
              rule: item.ruleId,
              clientScope:
                item.clientScope === "internal-service-hostname" ||
                item.clientScope === "external-client-origin"
                  ? item.clientScope
                  : undefined,
              ports:
                item.ruleId === "compose-application-target-port-mismatch"
                  ? portFacts(item.portFacts)
                  : undefined,
              advisory: item.certainty === "advisory",
              entities: strings(item.entities),
              evidence: strings(item.evidence),
            },
          ]
        : [],
    ),
    deployments: records(record(value.infrastructure)?.deployments),
  };
}

export interface FixPlan {
  correction: string;
  reason: string;
  expectedImpact: string;
  risks: string;
  validation: string;
  reviewRequired: true;
  risk: "moderate" | "high";
  patchPreview: "unavailable-with-snapshot-evidence";
  evidence: string;
}

export function fixPlan(
  rule: string,
  evidence: string,
  ports?: ReturnType<typeof portFacts>,
): FixPlan | undefined {
  if (!Object.hasOwn(guides, rule)) return;
  const [correction, reason, expectedImpact, risks, validation] =
    guides[rule as keyof typeof guides];
  return {
    correction: ports?.publishedHost
      ? "After confirming the intended listener, change the TCP mapping from " +
        ports.publishedHost +
        ":" +
        ports.containerTarget +
        " to " +
        ports.publishedHost +
        ":" +
        ports.applicationListener +
        " while preserving the host binding."
      : correction,
    reason,
    expectedImpact,
    risks,
    validation,
    evidence,
    reviewRequired: true,
    risk: rule === "policy-forbidden-package-dependency" ? "high" : "moderate",
    patchPreview: "unavailable-with-snapshot-evidence",
  };
}
