import { RemediationView } from "./remediation-view.js";
import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { boolean, list, object, string, number } from "./api.js";
import type { Api } from "./api.js";

export interface InvestigationFocus {
  comparisonScanId?: string;
  nodeId?: string;
  findingId?: string;
  systemFindingId?: string;
  systemEntityId?: string;
  systemRelationshipId?: string;
  category?: string;
  question?: string;
}

const categories = [
  ["overview", "Architecture overview"],
  ["dependency", "Dependencies"],
  ["diagnostic", "Diagnostics"],
  ["impact", "Potential impact"],
  ["cycle", "Cycles"],
  ["package", "Package relationships"],
  ["api", "API relationships"],
  ["improvement", "Architectural improvements"],
  ["remediation", "Remediation planning"],
] as const;

function job(value: unknown) {
  const data = object(value);
  if (data.schemaVersion !== 1)
    throw new Error("Unexpected investigation version.");
  const result = data.result === undefined ? undefined : object(data.result);
  const plan = result?.plan === undefined ? undefined : object(result.plan);
  return {
    id: string(data.id),
    conversationId: string(data.conversationId),
    duration:
      data.telemetry && object(data.telemetry).durationMs !== undefined
        ? number(object(data.telemetry).durationMs)
        : undefined,
    state: string(data.state),
    activity:
      data.toolActivity === undefined
        ? []
        : list(data.toolActivity, (value) => {
            const item = object(value);
            return { name: string(item.name), status: string(item.status) };
          }),
    error:
      data.error === undefined ? undefined : string(object(data.error).message),
    result: result && {
      status: string(result.status),
      tools: result.tools === undefined ? [] : list(result.tools, string),
      truncated: boolean(result.truncated),
      limitations: list(result.limitations, string),
      plan: plan && {
        correction: string(plan.correction),
        reason: string(plan.reason),
        expectedImpact: string(plan.expectedImpact),
        risks: string(plan.risks),
        risk: string(plan.risk),
        validation: string(plan.validation),
        locations: list(plan.locations, string),
      },
      claims: list(result.claims, (entry) => {
        const claim = object(entry);
        return {
          kind: string(claim.kind),
          text: string(claim.text),
          citations: list(claim.citations, (item) => {
            const citation = object(item);
            return {
              id: string(citation.handle),
              nodes: list(citation.nodeIds, string),
              findings: list(citation.findingIds, string),
              evidence: list(citation.evidenceIds, string),
              locations: list(citation.locations, string),
            };
          }),
        };
      }),
    },
  };
}

function preview(value: unknown) {
  const data = object(value);
  if (!boolean(data.required)) return null;
  return {
    model: string(data.model),
    destination: string(data.destination),
    fingerprint: string(data.fingerprint),
    payload: string(data.questionAndEvidence),
    instruction: string(data.instruction),
  };
}

export function InvestigateView({
  api,
  scanId,
  focus,
  inspectNode,
  inspectFinding,
}: {
  api: Api;
  scanId: string;
  focus: InvestigationFocus | undefined;
  inspectNode: (id: string) => void;
  inspectFinding: (id: string) => void;
}) {
  const [question, setQuestion] = useState(focus?.question ?? "");
  const [category, setCategory] = useState(focus?.category ?? "overview");
  const [id, setId] = useState("");
  const [conversationId, setConversationId] = useState("");
  const [shown, setShown] = useState<ReturnType<typeof preview>>(null);
  const providers = useQuery({
    queryKey: ["ai-providers"],
    retry: false,
    queryFn: () =>
      api("/ai/providers", (value) =>
        list(object(value).providers, (item) => {
          const provider = object(item);
          return {
            kind: string(provider.kind),
            tools: boolean(object(provider.capabilities).tools),
            streaming: boolean(object(provider.capabilities).streaming),
            model: string(provider.model),
            processing: string(provider.processing),
          };
        }),
      ),
  });
  const provider = providers.data?.[0];
  const payload = {
    scanId,
    question,
    category,
    comparisonScanId: focus?.comparisonScanId,
    nodeId: focus?.nodeId,
    findingId: focus?.findingId,
    systemFindingId: focus?.systemFindingId,
    systemEntityId: focus?.systemEntityId,
    systemRelationshipId: focus?.systemRelationshipId,
    conversationId: conversationId || undefined,
  };
  const start = useMutation({
    mutationFn: (fingerprint: string | undefined) =>
      api("/ai/investigations", job, {
        method: "POST",
        body: JSON.stringify({ ...payload, disclosure: fingerprint }),
      }),
    onSuccess: (result) => {
      setId(result.id);
      setConversationId(result.conversationId);
      setShown(null);
    },
  });
  const check = useMutation({
    mutationFn: () =>
      api("/ai/providers/check", (value) => string(object(value).status), {
        method: "POST",
      }),
  });
  const reset = useMutation({
    mutationFn: () =>
      api(
        `/ai/conversations/${encodeURIComponent(conversationId)}`,
        () => null,
        { method: "DELETE" },
      ),
    onSuccess: () => {
      setId("");
      setConversationId("");
      setQuestion("");
      setShown(null);
    },
  });
  const review = useMutation({
    mutationFn: () =>
      api("/ai/disclosure-preview", preview, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (result) => {
      if (result) setShown(result);
      else start.mutate(undefined);
    },
  });
  const status = useQuery({
    queryKey: ["ai-investigation", scanId, id],
    enabled: id !== "",
    retry: false,
    queryFn: () => api(`/ai/investigations/${encodeURIComponent(id)}`, job),
    refetchInterval: (query) =>
      query.state.data?.state === "running" ? 1000 : false,
  });
  const cancel = useMutation({
    mutationFn: () =>
      api(`/ai/investigations/${encodeURIComponent(id)}/cancel`, job, {
        method: "POST",
      }),
    onSuccess: () => {
      void status.refetch();
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    setShown(null);
    if (provider?.processing === "external") review.mutate();
    else start.mutate(undefined);
  }
  const busy =
    start.isPending ||
    review.isPending ||
    (id !== "" && (status.isPending || status.data?.state === "running"));
  const result = status.data?.result;
  return (
    <section className="panel">
      <h2>Investigate this scan</h2>
      <p className="muted">
        Static facts come from the selected snapshot. Model hypotheses and
        proposed corrections require review. Tool activity includes
        application-routed requests.
      </p>
      <p className="muted">
        {focus?.comparisonScanId && (
          <>
            Baseline <code>{focus.comparisonScanId}</code> to{" "}
          </>
        )}
        Snapshot <code>{scanId}</code>
      </p>
      {focus?.systemFindingId && (
        <RemediationView
          key={scanId + focus.systemFindingId}
          api={api}
          scanId={scanId}
          findingId={focus.systemFindingId}
        />
      )}
      {conversationId && (
        <div className="toolbar">
          <p>Follow-ups use this scan and one relevant previous question.</p>
          <button
            type="button"
            disabled={busy || reset.isPending}
            onClick={() => reset.mutate()}
          >
            Reset conversation
          </button>
        </div>
      )}
      {providers.isPending && (
        <p role="status">Checking model configuration…</p>
      )}
      {!providers.isPending && !providers.error && !provider && (
        <p className="muted">
          No model is enabled. You can still explore the deterministic graph and
          diagnostics. <a href="#diagnostics">Inspect retained evidence</a> or{" "}
          <a href="#graph">explore the graph</a>.
        </p>
      )}
      {provider && (
        <>
          <p className="muted">
            {provider.processing === "mock"
              ? "Mock provider (test fixture)"
              : provider.kind === "ollama"
                ? "Live · Ollama (local)"
                : provider.kind === "llama.cpp"
                  ? "Live · llama.cpp (local)"
                  : "Live · OpenAI-compatible (external)"}{" "}
            · Model <code>{provider.model}</code>
            {provider.tools ? " · Read-only tools" : " · Single request"}
            {provider.streaming && " · Buffered stream"}
          </p>
          <div className="toolbar">
            <button disabled={check.isPending} onClick={() => check.mutate()}>
              {check.isPending
                ? "Checking provider…"
                : "Check provider connection"}
            </button>
            {check.data && (
              <span role="status">
                {(
                  {
                    available: "Configured model found",
                    "model-not-found": "Configured model was not found",
                    mock: "Mock provider is active",
                    unsupported: "Provider has no metadata check",
                  } as Record<string, string>
                )[check.data] ?? "Provider check complete"}
              </span>
            )}
            {!check.isPending && !check.data && !check.error && (
              <span>Connection unchecked</span>
            )}
            {check.error && <p role="alert">{check.error.message}</p>}
          </div>
          {(focus?.nodeId || focus?.findingId || focus?.systemFindingId) && (
            <p>
              Selected{" "}
              {focus.findingId || focus.systemFindingId
                ? "finding"
                : "graph node"}{" "}
              included.
            </p>
          )}
          <form className="investigation-form" onSubmit={submit}>
            <fieldset disabled={busy || shown !== null}>
              <legend>Architecture question</legend>
              <div className="toolbar filters">
                <label>
                  Topic
                  <select
                    value={category}
                    onChange={(event) => setCategory(event.target.value)}
                  >
                    {categories.map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Question
                  <input
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    minLength={3}
                    maxLength={600}
                    required
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setQuestion(
                      "Summarize the architecture evidence in this scan.",
                    )
                  }
                >
                  Use an example question
                </button>
                <button type="submit">
                  {provider.processing === "external"
                    ? "Review disclosure"
                    : conversationId
                      ? "Ask follow-up"
                      : "Investigate"}
                </button>
              </div>
            </fieldset>
          </form>
        </>
      )}
      {shown && (
        <div className="notice">
          <h3>Approve external disclosure</h3>
          <p>
            The request goes to {shown.destination} using {shown.model}. Review
            the question and projected evidence before sending.
          </p>
          <details open>
            <summary>Exact model data</summary>
            <pre
              className="path"
              style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
            >
              {shown.payload}
            </pre>
          </details>
          <details>
            <summary>Model instructions</summary>
            <p>{shown.instruction}</p>
          </details>
          <div className="toolbar">
            <button
              disabled={start.isPending}
              onClick={() => start.mutate(shown.fingerprint)}
            >
              Authorize and send
            </button>
            <button disabled={start.isPending} onClick={() => setShown(null)}>
              Discard preview
            </button>
          </div>
        </div>
      )}
      {status.data?.state === "running" && (
        <div className="toolbar">
          <p role="status">Investigation running.</p>
          <button disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            Cancel investigation
          </button>
        </div>
      )}
      {status.data?.state === "cancelled" && (
        <p role="status">Investigation cancelled.</p>
      )}
      {status.data?.state === "running" && !!status.data.activity.length && (
        <section aria-label="Tool activity">
          <h3>Tool activity</h3>
          <ul>
            {status.data.activity.map(({ name, status }, index) => (
              <li key={index}>
                {name} · {status}
              </li>
            ))}
          </ul>
        </section>
      )}
      {[
        providers.error,
        reset.error,
        review.error,
        start.error,
        status.error,
        cancel.error,
      ].map(
        (error, index) =>
          error && (
            <p key={index} role="alert">
              {error.message}
            </p>
          ),
      )}
      {status.data?.duration !== undefined && (
        <p className="muted">
          Investigation took {status.data.duration} ms ·{" "}
          {status.data.activity.length} tool requests
        </p>
      )}
      {status.data?.error && (
        <p role="alert">
          {status.data.error} Open Architecture or Diagnostics to review stored
          evidence offline.
        </p>
      )}
      {result && (
        <>
          {result.plan && (
            <section className="finding">
              <h3>Proposed correction</h3>
              <p className="muted">
                Plan based on the static finding and its evidence.
              </p>
              <p>
                <span className="badge warning">
                  {result.plan.risk} risk · Owner review required
                </span>
              </p>
              <p>{result.plan.correction}</p>
              <p>{result.plan.reason}</p>
              <h4>Expected architectural impact</h4>
              <p>{result.plan.expectedImpact}</p>
              <h4>Potential impact and side effects</h4>
              <p>{result.plan.risks}</p>
              <h4>Validation</h4>
              <p>{result.plan.validation}</p>
              <h4>Affected evidence</h4>
              <ul>
                {result.plan.locations.map((location) => (
                  <li key={location}>
                    <code>{location}</code>
                  </li>
                ))}
              </ul>
              <p className="muted">
                This recommendation grants no write permission. Check patch
                eligibility separately.
              </p>
            </section>
          )}
          {result.tools.length > 0 && (
            <p>Investigation tools: {result.tools.join(", ")}</p>
          )}
          <h3>
            {status.data?.state === "failed"
              ? "Static guidance only"
              : result.status === "answered"
                ? "Model interpretation"
                : result.status === "unsupported"
                  ? "Unsupported question"
                  : "Insufficient evidence"}
          </h3>
          {result.truncated && (
            <p className="notice">
              The investigation used a bounded portion of this scan.
            </p>
          )}
          {result.claims.map((claim, index) => (
            <div className="finding" key={index}>
              <b>{claim.kind}</b>
              <p>{claim.text}</p>
              {claim.citations.map((citation) => (
                <div key={citation.id}>
                  <span>
                    {citation.id} · {citation.evidence.length} supporting
                    evidence references
                  </span>
                  {citation.locations.map((location) => (
                    <p className="path" key={location}>
                      {location}
                    </p>
                  ))}
                  <div className="toolbar">
                    {citation.nodes.map((node, offset) => (
                      <button key={node} onClick={() => inspectNode(node)}>
                        Open entity {offset + 1}
                      </button>
                    ))}
                    {citation.findings.map((finding, offset) => (
                      <button
                        key={finding}
                        onClick={() => inspectFinding(finding)}
                      >
                        Open finding {offset + 1}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
          <p className="muted">{result.limitations.join(" ")}</p>
        </>
      )}
    </section>
  );
}
