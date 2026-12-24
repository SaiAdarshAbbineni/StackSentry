import { randomUUID } from "node:crypto";
import {
  mkdir,
  lstat,
  realpath,
  readdir,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRepositoryText, scanRepository } from "@stacksentry/core";
import type { SourceFingerprint, SystemModel } from "@stacksentry/core";
import type { ScanStorage } from "@stacksentry/storage";
import type { FastifyInstance } from "fastify";
import { ApiError, within } from "./security.js";
import {
  candidate,
  hash,
  propose,
  readVerified,
  requireState,
  safeName,
  transition,
  validateProposal,
} from "./patch.js";
import type {
  RemediationTransaction as Tx,
  State,
  VerificationResult,
} from "./patch.js";

async function directory(id: string) {
  requireState(/^[a-f0-9-]{36}$/u.test(id));
  return join(await realpath(tmpdir()), "stacksentry-review-" + id);
}
async function identity(path: string) {
  const info = await lstat(path, { bigint: true });
  requireState(
    info.isDirectory() &&
      (process.platform === "win32" || (info.mode & 0o077n) === 0n) &&
      !info.isSymbolicLink() &&
      info.ino !== 0n &&
      (await realpath(path)) === path,
  );
  return [info.dev, info.ino, info.birthtimeNs].join(":");
}
async function intact(t: Tx) {
  const root = await directory(t.id);
  requireState(
    t.directoryIdentity &&
      (await identity(root)) === t.directoryIdentity &&
      t.owned,
  );
  const entries = await readdir(root);
  requireState(entries.length === t.owned.length);
  for (const fp of t.owned) {
    requireState(entries.includes(fp.path));
    await readVerified(root, fp);
  }
  return root;
}
export async function rollbackOwned(t: Tx) {
  const location = await directory(t.id);
  try {
    await lstat(location);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return;
    throw error;
  }
  const root = await intact(t);
  for (const fp of t.owned ?? []) {
    requireState((await identity(root)) === t.directoryIdentity);
    await readVerified(root, fp);
    await unlink(join(root, fp.path));
  }
  requireState((await identity(root)) === t.directoryIdentity);
  await rmdir(root);
}
function input(value: unknown, keys: string[]) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(value, k))
  )
    throw new ApiError(
      400,
      "REMEDIATION_INPUT",
      "Unexpected remediation fields.",
    );
  return value as Record<string, unknown>;
}
export function registerRemediation(
  app: FastifyInstance,
  store: ScanStorage,
  authorize: (scan: string) => void,
) {
  const base = "/api/v1/scans/:scan/remediation",
    path = base + "/:id";
  type Route = { Params: { scan: string; id: string; action: string } };
  const running = new Set<string>();
  const save = (t: Tx) => {
    store.recordRemediation(
      t,
      ["APPLYING", "APPLIED", "VERIFYING", "VERIFIED", "FAILED"].includes(
        t.state,
      ),
    );
    return t;
  };
  function read(scan: string, id?: string) {
    authorize(scan);
    return store.remediationHistory(scan, id).map((raw) => {
      const t = JSON.parse(raw) as Tx;
      requireState(
        t.schemaVersion === 1 &&
          (!id || t.id === id) &&
          t.plan.scanId === scan &&
          t.plan.repositoryId === t.repositoryId &&
          t.scanId === scan &&
          t.repositoryId === store.getScan(scan)?.repositoryId,
      );
      return t;
    });
  }
  function load(scan: string, id: string) {
    const t = read(scan, id)[0];
    if (!t)
      throw new ApiError(404, "NOT_FOUND", "No transaction for this scan.");
    return t;
  }
  app.get<Route>(base + "/eligibility", ({ params, query }) => {
    authorize(params.scan);
    const snapshot = store.getSnapshot(params.scan);
    const { findingId } = input(query, ["findingId"]);
    requireState(snapshot && typeof findingId === "string");
    try {
      return { eligible: true, candidate: candidate(snapshot, findingId) };
    } catch (error) {
      if (error instanceof ApiError)
        return { eligible: false, reason: error.message };
      throw error;
    }
  });
  app.get<Route>(base, ({ params }) => ({ items: read(params.scan) }));
  app.get<Route>(path, ({ params }) => load(params.scan, params.id));
  for (const key of ["history", "verification", "rollback"] as const)
    app.get<Route>(path + "/" + key, ({ params }) => ({
      result: load(params.scan, params.id)[key] ?? null,
    }));
  app.post<Route>(base, ({ params, body }) => {
    const scanId = params.scan;
    authorize(scanId);
    const { findingId } = input(body, ["findingId"]);
    const scan = store.getScan(scanId),
      snapshot = store.getSnapshot(scanId);
    requireState(
      scan?.status === "COMPLETED" && snapshot && typeof findingId === "string",
    );
    const selected = candidate(snapshot, findingId);
    const repositoryId = scan.repositoryId;
    return save({
      schemaVersion: 1,
      id: randomUUID(),
      revision: 0,
      scanId,
      repositoryId,
      state: "PROPOSED",
      expires: Date.now() + 900000,
      history: [{ schemaVersion: 1, state: "PROPOSED", at: Date.now() }],
      plan: {
        schemaVersion: 1,
        repositoryId,
        scanId,
        candidate: selected,
        expectedImpact:
          "Align the declared container target with the explicitly bound listener while retaining the published host port.",
        risks:
          "The application may use runtime overrides or a proxy. Confirm the intended listener.",
        limitations:
          "Isolated static subset only. Runtime behavior remains unverified.",
        verification: {
          schemaVersion: 1,
          scope: "static-subset",
          checks: [
            "Read back exact file hashes",
            "Rebuild static graph",
            "Check TCP alignment and compare diagnostics",
          ],
        },
      },
    });
  });
  app.post<Route>(path + "/:action", async ({ params, body }) => {
    const { action, id, scan } = params;
    let t = load(scan, id);
    requireState(!running.has(id), "Operation already running.");
    running.add(id);
    function move(state: State) {
      t = save(transition(t, state));
      return t;
    }
    async function rollback() {
      try {
        await rollbackOwned(t);
        t.rollback = { schemaVersion: 1, removed: true, manualReview: false };
        return move("ROLLED_BACK");
      } catch {
        t.rollback = { schemaVersion: 1, removed: false, manualReview: true };
        if (t.state !== "FAILED") move("FAILED");
        else {
          t.revision++;
          save(t);
        }
        throw new ApiError(
          409,
          "RECOVERY",
          "Workspace changed. Inspect the transaction directory manually. Nothing else will be removed automatically.",
        );
      }
    }
    try {
      if (action === "cancel" || action === "reject") {
        input(body, []);
        return move("CANCELLED");
      }
      if (action === "rollback") {
        const v = input(body, ["digest"]);
        requireState(
          t.proposal &&
            v.digest === t.proposal.digest &&
            ["APPLIED", "FAILED", "VERIFIED", "APPLYING", "VERIFYING"].includes(
              t.state,
            ),
        );
        if (t.state === "APPLYING" || t.state === "VERIFYING") move("FAILED");
        return await rollback();
      }
      requireState(
        ["preview", "validate", "approve", "apply"].includes(action),
        "Unknown operation.",
      );
      const preview = action === "preview" || action === "validate";
      const v = input(
        body,
        preview
          ? ["read", "generate"]
          : action === "approve"
            ? ["digest", "scope", "read"]
            : ["digest", "scope", "read", "verifyStatic"],
      );
      requireState(
        v.read === true &&
          (preview
            ? v.generate === true
            : v.scope === "isolated" &&
              t.proposal &&
              t.proposal.digest === v.digest),
      );
      if (action === "apply")
        requireState(
          v.verifyStatic === true &&
            t.state === "APPROVED" &&
            t.approval?.scope === "isolated" &&
            t.approval.digest === v.digest,
        );
      else if (action === "approve")
        requireState(t.state === "AWAITING_APPROVAL");
      else
        requireState(
          ["PROPOSED", "VALIDATED", "AWAITING_APPROVAL", "APPROVED"].includes(
            t.state,
          ),
        );
      const repo = store.getRepository(t.repositoryId),
        snapshot = store.getSnapshot(scan);
      requireState(repo && snapshot);
      const files = new Map<string, string>();
      const selected = t.plan.candidate;
      const fresh = async () => {
        authorize(scan);
        requireState(
          t.expires > Date.now() &&
            JSON.stringify(candidate(snapshot, selected.findingId)) ===
              JSON.stringify(selected),
        );
        for (const fp of selected.sources)
          files.set(fp.path, await readVerified(repo.root, fp));
        authorize(scan);
        requireState(
          t.expires > Date.now() && load(scan, id).revision === t.revision,
        );
      };
      try {
        await fresh();
      } catch {
        move("STALE");
        throw new ApiError(
          409,
          "STALE",
          "Source changed or review expired. Start from a fresh scan.",
        );
      }
      const original = files.get(selected.file);
      requireState(original);
      const { proposal, result } = propose(t, original);
      const validation = validateProposal(t, original, proposal);
      if (t.proposal)
        requireState(
          t.proposal.digest === proposal.digest &&
            JSON.stringify(t.proposal.change) ===
              JSON.stringify(proposal.change),
        );
      if (preview) {
        if (t.state === "PROPOSED") {
          t.proposal = {
            schemaVersion: 1,
            digest: proposal.digest,
            change: proposal.change,
          };
          t.validation = validation;
          move("VALIDATED");
        }
        if (t.state === "VALIDATED") move("AWAITING_APPROVAL");
        return { transaction: t, proposal };
      }
      if (action === "approve") {
        t.approval = {
          schemaVersion: 1,
          digest: proposal.digest,
          approvedAt: Date.now(),
          scope: "isolated",
        };
        return move("APPROVED");
      }
      const root = await directory(id);
      requireState(!within(repo.root, root));
      move("APPLYING");
      try {
        await mkdir(root, { mode: 0o700 });
        t.directoryIdentity = await identity(root);
        t.owned = [];
        t.revision++;
        save(t);
        for (const [name, text] of files) {
          requireState(
            safeName(name) && (await identity(root)) === t.directoryIdentity,
          );
          const content = name === selected.file ? result : text;
          await writeFile(join(root, name), content, {
            flag: "wx",
            mode: 0o600,
          });
          let owned: SourceFingerprint | undefined;
          await readRepositoryText(root, name, 65536, undefined, (fp) => {
            owned = fp;
          });
          requireState(owned && owned.sha256 === hash(content));
          t.owned.push(owned);
          t.revision++;
          save(t);
        }
        await intact(t);
        await fresh();
        move("APPLIED");
        move("VERIFYING");
        const after = await scanRepository(root, { maxFiles: 16, maxDepth: 1 });
        await intact(t);
        await fresh();
        const before = snapshot.system as SystemModel;
        const prior = new Set(
          [...before.findings, ...snapshot.findings].map((f) => f.id),
        );
        const current = [
          ...(after.system?.findings ?? []),
          ...(after.diagnostics?.findings ?? []),
        ];
        const added = current.filter((f) => !prior.has(f.id)).length;
        const removed = !current.some((f) => f.id === selected.findingId);
        const binding = before.deployment?.services.find(
          (s) =>
            selected.evidence.length &&
            s.id ===
              before.findings.find((f) => f.id === selected.findingId)
                ?.entities[0],
        );
        const aligned =
          !!binding &&
          after.system?.deployment?.services.some(
            (s) => s.id === binding.id && s.association === "explicit",
          ) === true &&
          after.system.infrastructure.deployments.some(
            (d) =>
              d.file === selected.file &&
              d.services.some(
                (s) =>
                  s.name === binding.name &&
                  s.ports.some(
                    (p) =>
                      p.target === selected.listener &&
                      p.published === selected.published,
                  ),
              ),
          );
        const services = (system?: SystemModel) =>
          JSON.stringify(
            system?.deployment?.services
              .map((s) => [s.id, s.association])
              .sort(),
          );
        const componentsStable = services(before) === services(after.system);
        const verification: VerificationResult = {
          componentsStable,
          schemaVersion: 1,
          before: prior.size,
          after: current.length,
          added,
          removed,
          aligned,
          runtimeVerified: false,
          passed:
            componentsStable &&
            aligned &&
            removed &&
            !added &&
            after.status === "completed" &&
            after.system?.status === "completed" &&
            after.profile?.files.length === files.size &&
            prior.size === current.length + 1,
        };
        t.verification = verification;
        if (verification.passed) return move("VERIFIED");
      } catch {
        // Preserve only safe metadata. A missing ownership record requires manual recovery.
      }
      move("FAILED");
      return await rollback();
    } finally {
      running.delete(id);
    }
  });
}
