import { createHash } from "node:crypto";
import { readRepositoryText, isSensitiveName } from "@stacksentry/core";
import type { SourceFingerprint, SystemModel } from "@stacksentry/core";
import type { ScanSnapshot } from "@stacksentry/storage";
import { ApiError } from "./security.js";

export type State =
  | "PROPOSED"
  | "VALIDATED"
  | "AWAITING_APPROVAL"
  | "APPROVED"
  | "APPLYING"
  | "APPLIED"
  | "VERIFYING"
  | "VERIFIED"
  | "FAILED"
  | "ROLLED_BACK"
  | "CANCELLED"
  | "STALE";
interface V1 {
  schemaVersion: 1;
}
export interface RemediationCandidate extends V1 {
  findingId: string;
  evidence: string[];
  file: string;
  line: number;
  published: number;
  target: number;
  listener: number;
  sources: SourceFingerprint[];
}
export interface VerificationPlan extends V1 {
  scope: "static-subset";
  checks: string[];
}
export interface RemediationPlan extends V1 {
  repositoryId: string;
  scanId: string;
  candidate: RemediationCandidate;
  expectedImpact: string;
  risks: string;
  limitations: string;
  verification: VerificationPlan;
}
export interface PatchFileChange extends V1 {
  path: string;
  line: number;
  before: string;
  after: string;
}
export interface PatchProposal extends V1 {
  change: PatchFileChange;
  digest: string;
  diff: string;
}
export interface PatchValidationResult extends V1 {
  digest: string;
  valid: true;
  checkedAt: number;
}
export interface RemediationApproval extends V1 {
  scope: "isolated";
  digest: string;
  approvedAt: number;
}
export interface VerificationResult extends V1 {
  passed: boolean;
  before: number;
  after: number;
  added: number;
  removed: boolean;
  componentsStable: boolean;
  aligned: boolean;
  runtimeVerified: false;
}
export interface RollbackResult extends V1 {
  removed: boolean;
  manualReview: boolean;
}
export interface RemediationAuditEvent extends V1 {
  state: State;
  at: number;
}
export interface RemediationTransaction extends V1 {
  id: string;
  scanId: string;
  repositoryId: string;
  revision: number;
  state: State;
  plan: RemediationPlan;
  expires: number;
  proposal?: Omit<PatchProposal, "diff">;
  validation?: PatchValidationResult;
  approval?: RemediationApproval;
  verification?: VerificationResult;
  rollback?: RollbackResult;
  history: RemediationAuditEvent[];
  owned?: SourceFingerprint[];
  directoryIdentity?: string;
}
const transitions: Record<State, State[]> = {
  PROPOSED: ["VALIDATED", "CANCELLED", "STALE"],
  VALIDATED: ["AWAITING_APPROVAL", "STALE", "CANCELLED"],
  AWAITING_APPROVAL: ["APPROVED", "STALE", "CANCELLED"],
  APPROVED: ["APPLYING", "STALE", "CANCELLED"],
  APPLYING: ["APPLIED", "FAILED"],
  APPLIED: ["VERIFYING", "FAILED", "ROLLED_BACK"],
  VERIFYING: ["VERIFIED", "FAILED"],
  VERIFIED: ["ROLLED_BACK", "FAILED"],
  FAILED: ["ROLLED_BACK"],
  STALE: [],
  CANCELLED: [],
  ROLLED_BACK: [],
};
export function requireState(
  ok: unknown,
  message = "Source or transaction changed. Refresh the scan and review again.",
): asserts ok {
  if (!ok) throw new ApiError(409, "REMEDIATION_CONFLICT", message);
}
export function transition(
  t: RemediationTransaction,
  next: State,
): RemediationTransaction {
  requireState(
    transitions[t.state].includes(next),
    "Invalid remediation transition.",
  );
  return {
    ...t,
    state: next,
    revision: t.revision + 1,
    history: [...t.history, { schemaVersion: 1, state: next, at: Date.now() }],
  };
}
export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export function safeName(name: string) {
  return (
    /^(?:compose\.ya?ml|stacksentry\.config\.json|[a-zA-Z][a-zA-Z0-9_-]{0,63}\.[jt]s)$/u.test(
      name,
    ) &&
    !isSensitiveName(name) &&
    !/(?:secret|token|credential|generated|password|private|bundle)/iu.test(
      name,
    )
  );
}
export function candidate(
  snapshot: ScanSnapshot,
  findingId: string,
): RemediationCandidate {
  const system = snapshot.system as SystemModel | undefined;
  const finding = system?.findings.find((f) => f.id === findingId);
  const ports = finding?.portFacts;
  const file = system?.deployment?.file;
  requireState(
    system?.status === "completed" &&
      system.deployment?.status === "standalone" &&
      finding?.ruleId === "compose-application-target-port-mismatch" &&
      ports?.publishedHost &&
      file &&
      /^compose\.ya?ml$/u.test(file),
    "Only a fully bound root Compose TCP mismatch is eligible.",
  );
  requireState(
    [
      ports.publishedHost,
      ports.containerTarget,
      ports.applicationListener,
    ].every((n) => Number.isInteger(n) && n > 0 && n <= 65535) &&
      ports.containerTarget !== ports.applicationListener,
  );
  const evidence = finding.evidence;
  const proof = system.sources.filter((e) => evidence.includes(e.id));
  const position = proof.find(
    (p) => p.id === evidence.at(-1) && p.file === file,
  );
  requireState(
    position &&
      proof.some((p) => p.file === "stacksentry.config.json") &&
      proof.some((p) => /\.[jt]s$/u.test(p.file)) &&
      evidence.every(
        (id) =>
          proof.some((p) => p.id === id) ||
          snapshot.evidence.some((e) => e.id === id),
      ),
  );
  const bound = system.deployment.services
    .filter((s) => s.association === "explicit")
    .flatMap((s) =>
      system.sources
        .filter((p) => s.evidence.includes(p.id))
        .map((p) => p.file),
    );
  const paths = [...new Set([...proof.map((p) => p.file), ...bound])].sort();
  requireState(
    paths.length >= 3 && paths.length <= 8 && paths.every(safeName),
    "This evidence set is outside the supported root file scope.",
  );
  const files = snapshot.fingerprints as SourceFingerprint[] | undefined;
  requireState(
    Array.isArray(files),
    "Missing scan fingerprints. Run a fresh full scan.",
  );
  const sources = paths.map((path) => {
    const fp = files.find((f) => f.path === path);
    requireState(
      fp?.schemaVersion === 1 &&
        fp.size <= 65536 &&
        /^[a-f0-9]{64}$/u.test(fp.sha256),
      "Missing source identity. Run a fresh full scan.",
    );
    return fp;
  });
  return {
    schemaVersion: 1,
    findingId,
    evidence,
    file,
    line: position.line,
    published: ports.publishedHost,
    target: ports.containerTarget,
    listener: ports.applicationListener,
    sources,
  };
}
export async function readVerified(root: string, fp: SourceFingerprint) {
  requireState(safeName(fp.path));
  let current: SourceFingerprint | undefined;
  const read = await readRepositoryText(
    root,
    fp.path,
    65536,
    undefined,
    (file) => {
      current = file;
    },
  );
  requireState(
    read.status === "ok" &&
      current &&
      current.identity === fp.identity &&
      current.sha256 === fp.sha256 &&
      current.size === fp.size,
  );
  return read.text;
}
export function propose(t: RemediationTransaction, original: string) {
  const { file, line, target, published, listener, sources } = t.plan.candidate;
  requireState(
    /^compose\.ya?ml$/u.test(file) &&
      Number.isSafeInteger(line) &&
      line > 0 &&
      Buffer.byteLength(original) <= 65536 &&
      sources.find((f) => f.path === file)?.sha256 === hash(original),
  );
  const lines = original.split("\n"),
    before = lines[line - 1];
  requireState(before && line < lines.length && before.length <= 512);
  const match =
    /^( +ports: *\[ *["'](?:127\.0\.0\.1:)?)(\d+):(\d+)((?:\/tcp)?["'] *\] *\r?)$/u.exec(
      before,
    );
  requireState(
    match &&
      match[2] === String(published) &&
      match[3] === String(target) &&
      listener !== target &&
      Number.isInteger(listener) &&
      listener >= 1 &&
      listener <= 65535,
    "Only an unambiguous quoted inline TCP mapping is supported.",
  );
  const after =
    match[1] + String(published) + ":" + String(listener) + match[4];
  lines[line - 1] = after;
  const result = lines.join("\n");
  const diff =
    "--- a/" +
    file +
    "\n+++ b/" +
    file +
    "\n@@ -" +
    line +
    ",1 +" +
    line +
    ",1 @@\n-" +
    before +
    "\n+" +
    after +
    "\n";
  requireState(Buffer.byteLength(diff) <= 2048);
  const change: PatchFileChange = {
    schemaVersion: 1,
    path: file,
    line,
    before: hash(original),
    after: hash(result),
  };
  const digest = hash(
    JSON.stringify([t.id, t.plan, t.expires, "isolated", change, diff]),
  );
  const proposal: PatchProposal = { schemaVersion: 1, change, digest, diff };
  return { result, proposal };
}
export function validateProposal(
  t: RemediationTransaction,
  original: string,
  proposal: PatchProposal,
) {
  requireState(
    JSON.stringify(propose(t, original).proposal) === JSON.stringify(proposal),
    "Patch differs from the authorized transformation.",
  );
  return {
    schemaVersion: 1,
    valid: true,
    digest: proposal.digest,
    checkedAt: Date.now(),
  } satisfies PatchValidationResult;
}
