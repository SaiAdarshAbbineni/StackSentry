import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { list, object, string, number } from "./api.js";
import type { Api, Scan } from "./api.js";

export function RuntimeView({ api, job }: { api: Api; job: Scan }) {
  const base = "/runtime/" + job.id + "/sessions";
  const [id, select] = useState("");
  const [config, setConfig] = useState(() => {
    const now = Date.now();
    return JSON.stringify(
      {
        synthetic: true,
        start: now - 3600000,
        end: now,
        expiresAt: now + 3600000,
        instances: [
          { id: "frontend", service: "web", started: now - 3600000 },
          { id: "backend", service: "api", started: now - 3600000 },
        ],
        thresholdMs: 250,
        allowed: null,
      },
      null,
      2,
    );
  });
  const [batch, setBatch] = useState("");
  const [question, ask] = useState("Which observed requests failed?");
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, show] = useState("All");
  const [offset, setOffset] = useState(0);
  const [detail, inspect] = useState("");
  const [answer, explain] = useState("");
  const path = base + "/" + id;
  const sessions = useQuery({
    queryKey: [base],
    gcTime: 0,
    refetchInterval: 30000,
    queryFn: () => api(base, (v) => list(object(v).items, string)),
  });
  const data = useQuery({
    queryKey: [path, offset],
    enabled: !!id,
    retry: false,
    gcTime: 0,
    refetchInterval: 30000,
    queryFn: async () => {
      const read = (kind: string) =>
        api(path + "/" + kind + "?limit=100&offset=" + offset, (v) => ({
          items: list(object(v).items, object),
          total: number(object(v).total),
        }));
      const [session, edges, findings, coverage] = await Promise.all([
        api(path, object),
        read("comparison"),
        read("findings"),
        read("coverage"),
      ]);
      return { session, edges, findings, coverage };
    },
  });
  function change(value: string) {
    select(value);
    fail("");
    inspect("");
    explain("");
    setOffset(0);
    show("All");
    setBatch("");
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    fail("");
    try {
      await action();
    } catch (e) {
      fail(
        e instanceof SyntaxError
          ? "Invalid JSON. Check the metadata format."
          : e instanceof Error
            ? e.message
            : "Runtime request failed.",
      );
    } finally {
      setBusy(false);
    }
  }
  const post = (payload: unknown) => ({
    method: "POST",
    body: JSON.stringify(payload),
  });
  const value = data.data;
  const s = value?.session;
  const expiry = s ? number(s.expiresAt) : undefined;
  useEffect(() => {
    if (expiry === undefined) return;
    const expire = () => {
      if (Date.now() < expiry) return;
      select("");
      inspect("");
      explain("");
      setBatch("");
      setOffset(0);
      fail(
        "Observation session expired. Choose a current session or authorize a new import.",
      );
      void sessions.refetch();
    };
    const timer = setTimeout(expire, Math.max(0, expiry - Date.now() + 1));
    document.addEventListener("visibilitychange", expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [expiry, id, sessions.refetch]);
  const evidence = (key: string) => (
    <button
      disabled={busy}
      onClick={() =>
        void run(async () =>
          inspect(
            await api(path + "/evidence/" + encodeURIComponent(key), (v) =>
              JSON.stringify(v, null, 2),
            ),
          ),
        )
      }
    >
      Inspect {key}
    </button>
  );
  return (
    <section className="panel runtime">
      <h2>Runtime sessions</h2>
      {sessions.data?.length === 0 && (
        <p className="muted">
          No stored sessions. Create one only with permission to import trace
          metadata.
        </p>
      )}
      <p>
        Import permitted metadata only. Sampling gaps can hide calls. Static
        scans stay unchanged.
      </p>
      <details>
        <summary>Create an observation session</summary>
        <p>
          Review UTC milliseconds, expiration, unique Compose service names and
          process IDs. Set an uncertain service to null. The example assumes
          synthetic data.
        </p>
        <textarea
          aria-label="Session metadata"
          rows={10}
          value={config}
          onChange={(e) => setConfig(e.target.value)}
        />
        <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const created = await api(
                base,
                object,
                post({
                  ...object(JSON.parse(config)),
                  schemaVersion: 1,
                  repositoryId: job.repositoryId,
                  scanId: job.id,
                  consent: true,
                }),
              );
              change(string(created.id));
              await sessions.refetch();
            })
          }
        >
          Authorize and create session
        </button>
      </details>
      <label>
        Observation session
        <select
          disabled={busy}
          aria-label="Observation session"
          value={id}
          onChange={(e) => change(e.target.value)}
        >
          <option value="">Select a session</option>
          {sessions.data?.map((key) => (
            <option key={key}>{key}</option>
          ))}
        </select>
      </label>
      {busy && <p role="status">Processing locally…</p>}
      {(error || sessions.error || data.error) && (
        <p role="alert">
          {error || "Unable to retrieve session. Check access and expiration."}
        </p>
      )}
      {s &&
        value &&
        !data.error &&
        expiry !== undefined &&
        expiry > Date.now() && (
          <>
            <h3>
              {s.synthetic ? "Synthetic traces" : "Imported observations"} ·{" "}
              {number(s.events)} requests
            </h3>
            <p>
              {new Date(number(s.start)).toISOString()} →{" "}
              {new Date(number(s.end)).toISOString()} · Expires{" "}
              {new Date(number(s.expiresAt)).toISOString()}
            </p>
            <p>
              {list(s.instances, object)
                .map(
                  (i) =>
                    string(i.id) +
                    " → " +
                    (i.service === null ? "unmapped" : string(i.service)),
                )
                .join(" · ")}
            </p>
            <details>
              <summary>Import trace JSON</summary>
              <p>
                Only v1 metadata is permitted. Omit headers, queries, bodies and
                secrets.
              </p>
              <textarea
                rows={6}
                aria-label="Trace batch"
                value={batch}
                onChange={(e) => setBatch(e.target.value)}
              />
              <button
                disabled={busy || !batch}
                onClick={() =>
                  void run(async () => {
                    await api(
                      path + "/batches",
                      object,
                      post({ ...object(JSON.parse(batch)), consent: true }),
                    );
                    change(id);
                    await data.refetch();
                  })
                }
              >
                Authorize trace import
              </button>
            </details>
            <h3>Coverage</h3>
            {value.coverage.items.map((c) => (
              <p key={string(c.id)}>
                {string(c.id)} · {number(c.count)} requests · sampling{" "}
                {c.sampling === null ? "unknown" : number(c.sampling)} ·{" "}
                {number(c.dropped)} dropped · {list(c.gaps, (x) => x).length}{" "}
                gaps
              </p>
            ))}
            <h3>Communication paths</h3>
            <p className="muted">
              Unobserved paths may be outside the time window. Ambiguous
              mappings cannot establish a service identity.
            </p>
            <div
              className="flow-list"
              aria-label="Observed communication graph"
            >
              {value.edges.items
                .filter(
                  (e) =>
                    number(e.requests) > 0 &&
                    filter !== "Static" &&
                    (filter === "All" ||
                      filter === "Observed" ||
                      filter === e.state),
                )
                .map((e, i) => (
                  <div key={i}>
                    <strong>{string(e.from)}</strong>
                    <span>{number(e.requests)} requests →</span>
                    <strong>{string(e.to)}</strong>
                  </div>
                ))}
            </div>
            <label>
              Relationship filter
              <select value={filter} onChange={(e) => show(e.target.value)}>
                {[
                  "All",
                  "Static",
                  "Observed",
                  "runtime-only",
                  "ambiguous",
                  "unobserved",
                ].map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
            {value.edges.items
              .filter(
                (e) =>
                  filter === "All" ||
                  filter === e.state ||
                  (filter === "Static" &&
                    (e.state === "correlated" || e.state === "unobserved")) ||
                  (filter === "Observed" && number(e.requests) > 0),
              )
              .map((e, i) => (
                <article key={i}>
                  <strong>
                    {string(e.from)} → {string(e.to)}
                  </strong>{" "}
                  · {string(e.state)}
                  {e.evidence !== null && (
                    <>
                      <p>
                        {number(e.requests)} calls · {number(e.errors)} errors (
                        {(100 * number(e.errorRate)).toFixed(1)}%) · median{" "}
                        {number(e.medianMs)} ms · p95 {number(e.p95Ms)} ms
                      </p>
                      {evidence(string(e.evidence))}
                    </>
                  )}
                </article>
              ))}
            <h3>Runtime findings · {value.findings.total}</h3>
            {value.findings.items.map((f, i) => (
              <article key={i}>
                <strong>{string(f.rule)}</strong> · {string(f.from)} →{" "}
                {string(f.to)} · {number(f.samples)} samples{" "}
                {evidence(string(f.evidence))}
              </article>
            ))}
            {offset > 0 && (
              <button onClick={() => setOffset(offset - 100)}>
                Previous page
              </button>
            )}
            {Math.max(
              value.edges.total,
              value.findings.total,
              value.coverage.total,
            ) >
              offset + 100 && (
              <button onClick={() => setOffset(offset + 100)}>Next page</button>
            )}
            {detail && <pre aria-label="Runtime evidence">{detail}</pre>}
            <h3>Local model investigation</h3>
            <p>
              Only the first 16 ranked relationships are eligible. Review
              hypotheses against the session above.
            </p>
            <input
              aria-label="Runtime question"
              value={question}
              onChange={(e) => ask(e.target.value)}
            />
            <button
              disabled={busy || !s.events}
              onClick={() =>
                void run(async () => {
                  explain("");
                  const result = await api(path + "/investigate", object, {
                    ...post({ question }),
                    signal: AbortSignal.timeout(70000),
                  });
                  const response = object(result.answer);
                  explain(
                    string(result.model) +
                      " · " +
                      string(response.status) +
                      " · " +
                      JSON.stringify(result.aliases) +
                      "\n" +
                      list(response.claims, object)
                        .map(
                          (c) =>
                            string(c.text) +
                            " [" +
                            list(c.citations, object)
                              .map(
                                (r) =>
                                  string(r.handle) +
                                  " " +
                                  string(r.runtimeEventId ?? "static"),
                              )
                              .join(", ") +
                            "]",
                        )
                        .join("\n"),
                  );
                })
              }
            >
              Ask local model
            </button>
            {answer && <pre aria-label="Runtime interpretation">{answer}</pre>}
            <details>
              <summary>Revoke access</summary>
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api(path, () => null, { method: "DELETE" });
                    change("");
                    await sessions.refetch();
                  })
                }
              >
                Delete session and evidence
              </button>
            </details>
          </>
        )}
    </section>
  );
}
