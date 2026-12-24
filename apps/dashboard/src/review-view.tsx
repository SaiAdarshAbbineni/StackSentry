import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { object, list, number, string, boolean } from "./api.js";
import type { Api } from "./api.js";
import { evidence } from "./api.js";

export function Locations({
  items,
  method = "Static extraction",
}: {
  items: string[];
  method?: string;
}) {
  return (
    <div className="proof">
      <small>
        {method} · {items.length} references
      </small>
      {items.map((item, i) => (
        <div key={i}>
          <span className="ref">E{i + 1}</span> <code>{item}</code>
        </div>
      ))}
      {!items.length && (
        <p>No retained source location for this observation.</p>
      )}
    </div>
  );
}

export function SystemIssues({
  api,
  id,
  open,
  mode,
}: {
  api: Api;
  id: string;
  open: (id: string) => void;
  mode: "overview" | "diagnostics" | "remediation";
}) {
  const [term, search] = useState(""),
    [level, severity] = useState(""),
    [confidence, certainty] = useState(""),
    [offset, page] = useState(0),
    [selected, select] = useState(""),
    [policy, scope] = useState(false);
  const compact = mode === "overview";
  const path = "/scans/" + id + "/system/";
  const request = useQuery({
    queryKey: ["issue", id, mode, term, level, confidence, offset, policy],
    queryFn: () =>
      api(
        path +
          "findings?" +
          new URLSearchParams({
            offset: String(offset),
            limit: compact ? "3" : "12",
            term,
            ...(level ? { level } : {}),
            ...(confidence ? { confidence } : {}),
            ...(mode === "remediation"
              ? { category: "compose-application-target-port-mismatch" }
              : policy
                ? { category: "governance-" }
                : {}),
          }).toString(),
        (v) => {
          const d = object(v);
          return {
            counts: list(d.counts, number),
            total: number(d.total),
            partial: boolean(d.partial),
            items: list(d.items, object),
          };
        },
      ),
  });
  const context = useQuery({
    queryKey: ["issue-context", id, selected],
    enabled: !!selected,
    queryFn: () =>
      api(path + "context?finding=" + encodeURIComponent(selected), (v) => {
        const d = object(v);
        return {
          locations: [
            ...list(d.configuration, (c) => {
              const p = object(c);
              return [string(p.file), number(p.line), number(p.column)].join(
                ":",
              );
            }),
            ...list(d.source, (s) => evidence(s).location),
          ],
          entities: list(d.entities, (e) => string(object(e).label)),
          limits: list(d.limitations, string),
          related: list(d.related, (i) => string(object(i).title)),
          impact: Array.isArray(d.potentialImpact)
            ? d.potentialImpact.length
            : null,
        };
      }),
  });
  const data = request.data;
  function reset() {
    page(0);
    select("");
  }
  return (
    <section className="panel findings-panel">
      <div className="toolbar">
        <h2>
          {mode === "remediation"
            ? "Compose correction candidates"
            : "System diagnostics"}
        </h2>
        {data && (
          <div className="row counts">
            {data.counts.map((count, i) => (
              <span className={["critical", "warn", "info"][i]} key={i}>
                {count} {["error", "warning", "info"][i]}
                {count === 1 || i === 2 ? "" : "s"}
              </span>
            ))}
          </div>
        )}
      </div>
      {mode === "diagnostics" && (
        <div className="toolbar filters">
          <label>
            Component, package or rule
            <input
              type="search"
              maxLength={100}
              value={term}
              onChange={(e) => {
                search(e.target.value);
                reset();
              }}
            />
          </label>
          <label>
            System severity
            <select
              value={level}
              onChange={(e) => {
                severity(e.target.value);
                reset();
              }}
            >
              <option value="">Any severity</option>
              {["error", "warning", "info"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            System certainty
            <select
              value={confidence}
              onChange={(e) => {
                certainty(e.target.value);
                reset();
              }}
            >
              <option value="">Any certainty</option>
              <option>supported</option>
              <option>advisory</option>
            </select>
          </label>
          <button
            aria-pressed={policy}
            onClick={() => {
              scope(!policy);
              reset();
            }}
          >
            Governance only
          </button>
          <a href="#runtime">Runtime evidence</a>
        </div>
      )}
      {request.isPending && <p role="status">Reading system diagnostics…</p>}
      {request.isError && (
        <p role="alert">
          No system projection available. Try a fresh full scan.{" "}
          <button onClick={() => void request.refetch()}>Retry</button>
        </p>
      )}
      {data?.partial && (
        <p className="notice">
          Partial system coverage. Some relationships could not be checked.
        </p>
      )}
      {data?.total === 0 && (
        <p className="muted">
          No matching system findings within the observed scope.
        </p>
      )}
      {data?.items.map((f) => {
        const key = string(f.id),
          active = selected === key,
          port = f.portFacts ? object(f.portFacts) : null;
        return (
          <article key={key} className="issue">
            <div className="issue-line">
              <span className={"badge " + string(f.severity)}>
                {string(f.severity)}
              </span>
              <div>
                <strong>{string(f.title)}</strong>
                <div className="muted">
                  {port
                    ? "Container target " +
                      number(port.containerTarget) +
                      " · Application listener " +
                      number(port.applicationListener)
                    : string(f.ruleId)}{" "}
                  · {string(f.certainty)}
                </div>
              </div>
              <button
                aria-expanded={active}
                onClick={() => select(active ? "" : key)}
              >
                {active ? "Close evidence" : "View evidence"}
              </button>
            </div>
            {active && (
              <div className="issue-detail">
                <p>{string(f.investigation)}</p>
                {context.isPending ? (
                  <p role="status">Retrieving evidence…</p>
                ) : context.data ? (
                  <>
                    <Locations items={context.data.locations} />
                    <p>
                      Involved components ·{" "}
                      {context.data.entities.join(" · ") || "Unknown"}
                    </p>
                    {context.data.impact !== null && (
                      <p>Potential dependents shown · {context.data.impact}</p>
                    )}
                    {context.data.related.length > 0 && (
                      <p>
                        Related findings · {context.data.related.join(" · ")}
                      </p>
                    )}
                    <p className="muted">
                      {context.data.limits.join(" ")} Static evidence cannot
                      establish a runtime failure.
                    </p>
                    <details>
                      <summary>Open verified evidence in VS Code</summary>
                      <p>
                        Run StackSentry: Scan in this local workspace, then
                        StackSentry: Evidence and select{" "}
                        <code>{string(f.ruleId)}</code>. The editor checks the
                        newest authorized snapshot and rejects stale files.
                        Historical coordinates may no longer match.
                      </p>
                    </details>
                  </>
                ) : (
                  <p role="alert">
                    Evidence unavailable. Reopen this finding or rescan.
                  </p>
                )}
                <button className="primary" onClick={() => open(key)}>
                  {port
                    ? "Investigate and review correction"
                    : "Investigate finding"}
                </button>
              </div>
            )}
          </article>
        );
      })}
      {data && data.total > data.items.length && (
        <div className="row">
          {compact ? (
            <a href="#diagnostics">All system findings ({data.total})</a>
          ) : (
            <>
              <button disabled={!offset} onClick={() => page(offset - 12)}>
                Previous findings
              </button>
              <span>
                {offset + 1}–{offset + data.items.length} of {data.total}
              </span>
              <button
                disabled={offset + 12 >= data.total}
                onClick={() => page(offset + 12)}
              >
                More findings
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function PolicyDetails({ api, id }: { api: Api; id: string }) {
  const check = useMutation({
    mutationFn: () =>
      api(
        "/scans/" + id + "/policy-review",
        (v) => {
          const d = object(v);
          return [
            ...list(d.rules, object),
            ...list(d.forbidden, object),
            ...list(d.contracts, object),
          ];
        },
        { method: "POST", body: JSON.stringify({ consent: true }) },
      ),
  });
  return (
    <section className="panel">
      <h2>Local policy file</h2>
      <p>
        Read validated rules, rationale, suppressions and expiry from
        stacksentry.config.json. Only available for the latest scan and a
        matching file fingerprint.
      </p>
      <button disabled={check.isPending} onClick={() => check.mutate()}>
        Authorize policy read
      </button>
      {check.isError && (
        <p role="alert">
          No matching policy. Check file validity and select the latest full
          scan.
        </p>
      )}
      {check.data?.length === 0 && <p>No active declarations.</p>}
      {check.data?.map((r, i) => (
        <article className="finding" key={i}>
          {Object.entries(r).map(([k, v]) => (
            <div key={k}>
              <strong>{k}</strong> ·{" "}
              {typeof v === "string" ? v : JSON.stringify(v)}
            </div>
          ))}
        </article>
      ))}
    </section>
  );
}

export function GitReview({
  api,
  repo,
  enabled,
}: {
  api: Api;
  repo: string;
  enabled: boolean;
}) {
  const [base, setBase] = useState(""),
    [head, setHead] = useState("HEAD"),
    [format, choose] = useState("markdown");
  const control = useRef<AbortController | null>(null);
  useEffect(() => () => control.current?.abort(), []);
  const mutation = useMutation({
    mutationFn: async () => {
      const c = new AbortController();
      control.current = c;
      return api(
        "/repositories/" + repo + "/git-review",
        (v) => {
          const d = object(v),
            r = object(JSON.parse(string(d.json)) as unknown);
          if (r.schemaVersion !== 1) throw new Error();
          return {
            files: list(d.files, object),
            coverage: string(r.coverage),
            violations: number(r.violations),
            impacts: list(r.impacts, object),
            texts: new Map([
              ["json", string(d.json)],
              ["markdown", string(d.markdown)],
              ["sarif", string(d.sarif)],
            ]),
          };
        },
        {
          method: "POST",
          body: JSON.stringify({ base, head, consent: true }),
          signal: AbortSignal.any([c.signal, AbortSignal.timeout(95000)]),
        },
      );
    },
  });
  const data = mutation.data,
    preview = data?.texts.get(format) ?? "";
  return (
    <section className="panel">
      <h2>Compare Git revisions</h2>
      {!enabled ? (
        <p>
          Git review is off. The service operator can set
          STACKSENTRY_ENABLE_GIT=1 before startup for trusted local Git stores.
          Stored comparisons remain available below.
        </p>
      ) : (
        <>
          <p>
            Use a full commit SHA or HEAD. Authorize two local scans of
            temporary blob copies. Uncommitted changes are excluded.
          </p>
          <form
            className="toolbar git-form"
            onSubmit={(e) => {
              e.preventDefault();
              mutation.mutate();
            }}
          >
            <label>
              Base revision
              <input
                required
                pattern="HEAD|[a-f0-9]{40}"
                placeholder="40-character commit SHA"
                value={base}
                disabled={mutation.isPending}
                onChange={(e) => {
                  setBase(e.target.value);
                  mutation.reset();
                }}
              />
            </label>
            <label>
              Head revision
              <input
                required
                pattern="HEAD|[a-f0-9]{40}"
                value={head}
                disabled={mutation.isPending}
                onChange={(e) => {
                  setHead(e.target.value);
                  mutation.reset();
                }}
              />
            </label>
            <button disabled={mutation.isPending} className="primary">
              Authorize Git comparison
            </button>
          </form>
          {mutation.isPending && (
            <p role="status">
              Reading revisions and analyzing changes…{" "}
              <button onClick={() => control.current?.abort()}>
                Cancel comparison
              </button>
            </p>
          )}
          {mutation.isError && (
            <p role="alert">
              {control.current?.signal.aborted
                ? "Comparison cancelled."
                : "Check both local commits, allowlist and size limits. Linked worktrees and missing history are unsupported."}
            </p>
          )}
          {data && (
            <>
              <h3 role="status">
                {data.files.length} changed files · {data.violations} threshold
                violations · {data.coverage}
              </h3>
              {data.coverage === "partial" && (
                <p className="notice">
                  Review incomplete. Removed observations may reflect coverage
                  loss.
                </p>
              )}
              <ul className="scroll-list">
                {data.files.map((f, i) => (
                  <li key={i}>
                    <code>
                      {string(f.code)}{" "}
                      {f.previous ? string(f.previous) + " → " : ""}
                      {string(f.file)}
                    </code>
                  </li>
                ))}
              </ul>
              <details>
                <summary>Potential impact paths</summary>
                {data.impacts.map((a, i) => (
                  <div key={i}>
                    <b>
                      {string(a.side)} · {string(a.changed)}
                    </b>
                    {list(a.paths, (p) => list(p, string)).map((p, j) => (
                      <p key={j} className="path-line">
                        {p.join(" ← ")}
                      </p>
                    ))}
                  </div>
                ))}
              </details>
              <div className="toolbar">
                <label>
                  Report preview
                  <select
                    value={format}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="markdown">Markdown</option>
                    <option value="json">JSON v1</option>
                    <option value="sarif">SARIF 2.1.0</option>
                  </select>
                </label>
                <button
                  onClick={() => {
                    const link = document.createElement("a");
                    link.href = URL.createObjectURL(
                      new Blob([preview], { type: "text/plain" }),
                    );
                    link.download =
                      "review." + (format === "markdown" ? "md" : format);
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
                  }}
                >
                  Save report locally
                </button>
              </div>
              <p className="muted">
                Inspect relative paths before sharing. No upload or PR comment
                is sent.
              </p>
              <pre className="preview" tabIndex={0}>
                {preview}
              </pre>
            </>
          )}
        </>
      )}
    </section>
  );
}
