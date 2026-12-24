import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { object, string, list, number, boolean } from "./api.js";
import type { Api } from "./api.js";
type Row = Record<string, unknown>;
export function RemediationView({
  api,
  scanId,
  findingId,
}: {
  api: Api;
  scanId: string;
  findingId: string;
}) {
  const base = "/scans/" + scanId + "/remediation";
  const [selected, select] = useState("");
  const [preview, show] = useState<Row>();
  const [consent, allow] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, fail] = useState("");
  const available = useQuery({
    queryKey: [base, findingId],
    queryFn: () =>
      api(
        base + "/eligibility?findingId=" + encodeURIComponent(findingId),
        object,
      ),
    retry: false,
  });
  const history = useQuery({
    queryKey: [base],
    queryFn: () => api(base, (v) => list(object(v).items, object)),
    gcTime: 0,
    refetchInterval: busy ? 1500 : false,
  });
  const items =
    history.data?.filter(
      (t) => object(object(t.plan).candidate).findingId === findingId,
    ) ?? [];
  const tx = items.find((t) => t.id === selected) ?? items[0];
  const plan = tx && object(tx.plan);
  const candidate = plan
    ? object(plan.candidate)
    : available.data?.eligible
      ? object(available.data.candidate)
      : undefined;
  const state = tx ? string(tx.state) : "";
  const proposal = tx?.proposal ? object(tx.proposal) : undefined;
  const reviewed =
    proposal && preview?.digest === proposal.digest && selected === tx?.id;
  function reset(id: string) {
    select(id);
    allow(false);
    show(undefined);
    fail("");
  }
  async function send(action: string) {
    setBusy(action);
    fail("");
    try {
      const payload =
        action === "create"
          ? { findingId }
          : action === "preview"
            ? { read: consent, generate: true }
            : action === "rollback"
              ? { digest: proposal?.digest }
              : action === "approve" || action === "apply"
                ? {
                    read: consent,
                    digest: proposal?.digest,
                    scope: "isolated",
                    ...(action === "apply" ? { verifyStatic: true } : {}),
                  }
                : {};
      const response = await api(
        action === "create" ? base : base + "/" + string(tx?.id) + "/" + action,
        object,
        {
          method: "POST",
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(60000),
        },
      );
      if (action === "create") reset(string(response.id));
      if (action === "preview") {
        select(string(tx?.id));
        show(object(response.proposal));
      }
      if (
        action === "apply" ||
        action === "reject" ||
        action === "rollback" ||
        action === "cancel"
      )
        reset(string(response.id));
    } catch {
      show(undefined);
      fail(
        "Operation stopped. Check the current state and source fingerprints. Rescan changed files. Preserve any workspace flagged for manual review.",
      );
    } finally {
      await history.refetch();
      setBusy("");
    }
  }
  const button = (action: string, label: string, disabled = false) => (
    <button
      type="button"
      disabled={!!busy || disabled}
      onClick={() => void send(action)}
    >
      {label}
    </button>
  );
  if (available.data?.eligible === false && !tx)
    return (
      <p>
        Patch preview unavailable. {string(available.data.reason)} Guidance
        only.
      </p>
    );
  return (
    <section className="finding runtime">
      <h3>Isolated correction</h3>
      <p className="notice">
        Review inputs → Validate diff → Approve isolated copy → Verify → Retain
        or roll back
      </p>
      <p>
        Source fingerprints are checked again before application. Static
        verification cannot prove runtime repair. Original files stay unchanged.
      </p>
      {available.error || history.error ? (
        <p role="alert">Unable to check correction eligibility.</p>
      ) : null}
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Processing {busy}…</p>}
      {candidate && (
        <>
          <p>
            Finding <code>{findingId}</code>
          </p>
          <p>
            Hypothesis · The target {number(candidate.target)} may miss the
            listener on {number(candidate.listener)}. Keep host port{" "}
            {number(candidate.published)}.
          </p>
          <h4>Reviewed inputs</h4>
          {list(candidate.sources, object).map((f) => (
            <p key={string(f.path)}>
              <strong>{string(f.path)}</strong> · {number(f.size)} bytes
              <br />
              <code>{string(f.sha256)}</code>
            </p>
          ))}
          <section>
            <h4>Supporting evidence</h4>
            {list(candidate.evidence, string).map((id) => (
              <pre key={id}>{id}</pre>
            ))}
          </section>
          {button("create", "Generate correction plan")}
          {tx && plan && (
            <>
              <label>
                Transaction history
                <select
                  disabled={!!busy}
                  value={string(tx.id)}
                  onChange={(e) => reset(e.target.value)}
                >
                  {items.map((t) => (
                    <option key={string(t.id)} value={string(t.id)}>
                      {string(t.state)} · {string(t.id)}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                State · <strong>{state}</strong>
              </p>
              <p>
                {string(plan.expectedImpact)} {string(plan.risks)}{" "}
                {string(plan.limitations)}
              </p>
              <p>
                Verification ·{" "}
                {list(object(plan.verification).checks, string).join(" → ")}
              </p>
              {[
                "PROPOSED",
                "VALIDATED",
                "AWAITING_APPROVAL",
                "APPROVED",
              ].includes(state) && (
                <>
                  <label>
                    <input
                      style={{ width: "auto", display: "inline" }}
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => {
                        allow(e.target.checked);
                        show(undefined);
                      }}
                    />{" "}
                    Authorize bounded reads of these files for this review and
                    revalidation
                  </label>
                  {button("preview", "Generate verified diff", !consent)}
                  {reviewed && preview && (
                    <>
                      <h4>Verified patch · {string(candidate.file)}</h4>
                      <pre>{string(preview.diff)}</pre>
                      <code>{string(preview.digest)}</code>
                      <p>
                        Expires {new Date(number(tx.expires)).toISOString()}.
                        Only the temporary copy can change.
                      </p>
                      {state === "AWAITING_APPROVAL" &&
                        button(
                          "approve",
                          "Approve exact isolated patch",
                          !consent,
                        )}
                      {state === "APPROVED" &&
                        button(
                          "apply",
                          "Apply in isolation and run static checks",
                          !consent,
                        )}
                    </>
                  )}
                  {state === "AWAITING_APPROVAL"
                    ? button("reject", "Reject patch")
                    : button("cancel", "Cancel transaction")}
                </>
              )}
              {tx.verification !== undefined && (
                <>
                  <h4>Static comparison</h4>
                  <p>
                    Findings {number(object(tx.verification).before)} →{" "}
                    {number(object(tx.verification).after)} · Added{" "}
                    {number(object(tx.verification).added)} · Target aligned{" "}
                    {boolean(object(tx.verification).aligned) ? "yes" : "no"} ·
                    Service bindings unchanged{" "}
                    {boolean(object(tx.verification).componentsStable)
                      ? "yes"
                      : "no"}
                  </p>
                </>
              )}
              {state === "VERIFIED" && (
                <p>
                  Static correction verified in isolation. Runtime repair
                  remains unverified.
                </p>
              )}
              {tx.rollback !== undefined && (
                <p>
                  {object(tx.rollback).removed
                    ? "Isolated workspace removed."
                    : "Manual recovery required. Preserve unexpected edits."}
                </p>
              )}
              {[
                "APPLYING",
                "APPLIED",
                "VERIFYING",
                "VERIFIED",
                "FAILED",
              ].includes(state) && (
                <>
                  <p>
                    Local temporary directory · stacksentry-review-
                    {string(tx.id)}
                  </p>
                  {button("rollback", "Roll back isolated copy")}
                </>
              )}
              <details>
                <summary>Audit trail</summary>
                {list(tx.history, object).map((e, i) => (
                  <p key={i}>
                    {new Date(number(e.at)).toISOString()} · {string(e.state)}
                  </p>
                ))}
              </details>
            </>
          )}
        </>
      )}
    </section>
  );
}
