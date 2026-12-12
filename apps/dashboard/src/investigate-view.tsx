import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { boolean, list, object, string } from "./api.js";
import type { Api } from "./api.js";

export interface InvestigationFocus {
  nodeId?: string;
  findingId?: string;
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
  return {
    id: string(data.id),
    conversationId: string(data.conversationId),
    state: string(data.state),
    error:
      data.error === undefined ? undefined : string(object(data.error).message),
    result: result && {
      status: string(result.status),
      tools: result.tools === undefined ? [] : list(result.tools, string),
      truncated: boolean(result.truncated),
      limitations: list(result.limitations, string),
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
    nodeId: focus?.nodeId,
    findingId: focus?.findingId,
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
      {conversationId && (
        <div className="toolbar">
          <p>Follow-ups use this scan and up to three previous questions.</p>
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
          diagnostics.
        </p>
      )}
      {provider && (
        <>
          <p className="muted">
            {provider.model} ·{" "}
            {provider.processing === "external"
              ? "External processing"
              : provider.processing === "mock"
                ? "Mock provider (test fixture)"
                : "Local processing"}
          </p>
          {(focus?.nodeId || focus?.findingId) && (
            <p>
              Selected {focus.findingId ? "finding" : "graph node"} included.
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
      {status.data?.error && <p role="alert">{status.data.error}</p>}
      {result && (
        <>
          {result.tools.length > 0 && (
            <p>Model tool requests: {result.tools.join(", ")}</p>
          )}
          <h3>
            {result.status === "answered"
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
