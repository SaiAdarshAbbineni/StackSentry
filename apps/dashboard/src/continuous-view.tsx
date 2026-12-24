import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { boolean, list, number, object, scan, string } from "./api.js";
import type { Api } from "./api.js";
import type { InvestigationFocus } from "./investigate-view.js";

function monitoring(value: unknown) {
  const data = object(value);
  return {
    mode: string(data.mode),
    health: string(data.health),
    watchIssue:
      data.watchIssue === undefined
        ? null
        : {
            phase: string(object(data.watchIssue).phase),
            code: string(object(data.watchIssue).code),
          },
    pending: boolean(data.pending),
    reconciling: boolean(data.reconciling),
    stale: boolean(data.stale),
    running: data.running === null ? null : string(data.running),
    latest: data.latestCompleted === null ? null : string(data.latestCompleted),
  };
}

export function Monitoring({
  api,
  repo,
  open,
}: {
  api: Api;
  repo: string;
  open: (id: string) => void;
}) {
  const client = useQueryClient();
  const endpoint = `/repositories/${repo}/monitoring`;
  const status = useQuery({
    queryKey: ["monitoring", repo],
    queryFn: () => api(endpoint, monitoring),
    refetchInterval: (query) =>
      query.state.data?.mode === "active" ? 1300 : false,
  });
  const action = useMutation({
    mutationFn: (operation: "start" | "stop" | "pause" | "resume") =>
      api(endpoint + "/" + operation, monitoring, { method: "POST" }),
    onSuccess: (data) => client.setQueryData(["monitoring", repo], data),
  });
  const current = status.data;
  const running = current?.running;
  const latest = current?.latest;
  useEffect(() => {
    void client.invalidateQueries({ queryKey: ["scans", repo] });
  }, [client, repo, running, latest]);
  return (
    <section className="panel monitoring-panel">
      <div className="system-heading">
        <h2>Repository monitoring</h2>
        {current && (
          <span
            className={
              "badge " +
              (current.health === "healthy"
                ? "completed"
                : current.health === "degraded"
                  ? "warning"
                  : "")
            }
          >
            {current.mode} · {current.health}
          </span>
        )}
      </div>
      {status.isPending && <p role="status">Loading watcher status…</p>}
      {current && (
        <>
          <p className="muted">
            Monitoring queues incremental scans for changes under this
            registered root.
          </p>
          {current.watchIssue && (
            <p className="notice">
              Watch {current.watchIssue.phase.replaceAll("-", " ")} reported{" "}
              {current.watchIssue.code}. Run an incremental scan to refresh
              history while checking this directory.
            </p>
          )}
          {current.pending && (
            <p role="status">
              {current.reconciling
                ? "Reconciliation pending"
                : "Changes pending"}
            </p>
          )}
          {current.running && <p role="status">Analysis queued or running</p>}
          {current.stale && (
            <p className="notice">The last completed snapshot may be stale.</p>
          )}
          <div className="toolbar">
            {current.mode === "stopped" ? (
              <button
                disabled={action.isPending}
                onClick={() => action.mutate("start")}
              >
                Enable monitoring
              </button>
            ) : (
              <>
                <button
                  disabled={action.isPending}
                  onClick={() => action.mutate("stop")}
                >
                  Stop monitoring
                </button>
                {current.mode === "paused" ? (
                  <button
                    disabled={action.isPending}
                    onClick={() => action.mutate("resume")}
                  >
                    Resume monitoring
                  </button>
                ) : (
                  <button
                    disabled={action.isPending}
                    onClick={() => action.mutate("pause")}
                  >
                    Pause monitoring
                  </button>
                )}
              </>
            )}
            {latest && (
              <button onClick={() => open(latest)}>
                Open latest completed scan
              </button>
            )}
          </div>
        </>
      )}
      {(status.error || action.error) && (
        <p role="alert">{(status.error ?? action.error)?.message}</p>
      )}
    </section>
  );
}

function comparison(value: unknown) {
  const data = object(value);
  const status = string(data.status);
  if (status !== "complete")
    return { status, reason: string(data.reason), groups: [], next: null };
  const groups = Object.entries(object(data.groups)).map(([name, entry]) => {
    const group = object(entry);
    const counts = object(group.counts);
    return {
      name,
      counts: [
        number(counts.added),
        number(counts.removed),
        number(counts.changed),
      ],
      items: list(group.items, (value) => {
        const item = object(value);
        const detail = object(item.after ?? item.before);
        return {
          change: string(item.change),
          id: string(detail.id),
          label: string(detail.label),
          nodes: list(detail.nodes, string),
        };
      }),
    };
  });
  return {
    status,
    reason: "",
    groups,
    next: data.next === null ? null : number(data.next),
  };
}

export function Changes({
  api,
  repo,
  inspect,
  investigate,
}: {
  api: Api;
  repo: string;
  inspect: (scan: string, node: string) => void;
  investigate: (scan: string, focus: InvestigationFocus) => void;
}) {
  const [before, setBefore] = useState("");
  const [after, setAfter] = useState("");
  const [offset, setOffset] = useState(0);
  const history = useQuery({
    queryKey: ["scans", repo, "comparison"],
    queryFn: () =>
      api(`/scans?repositoryId=${repo}&limit=100`, (value) =>
        list(object(value).items, scan),
      ),
  });
  const diff = useQuery({
    queryKey: ["changes", before, after, offset],
    enabled: !!before && !!after,
    queryFn: () =>
      api(
        `/scans/${before}/compare?target=${after}&offset=${offset}`,
        comparison,
      ),
  });
  const choices = history.data?.map((item) => (
    <option key={item.id} value={item.id}>
      {new Date(item.createdAt).toLocaleString()} · {item.status}
    </option>
  ));
  const groupLabels: Record<string, string> = {
    systemFindings: "System findings",
    systemEntities: "System entities",
    systemRelationships: "System relationships",
    nodes: "Source graph nodes",
    relationships: "Source graph relationships",
    findings: "Source findings",
    packages: "Packages",
  };
  return (
    <section className="panel">
      <h2>Compare architecture snapshots</h2>
      <div className="toolbar filters">
        <label>
          Before snapshot
          <select
            value={before}
            onChange={(event) => {
              setBefore(event.target.value);
              setOffset(0);
            }}
          >
            <option value="">Choose a baseline</option>
            {choices}
          </select>
        </label>
        <label>
          After snapshot
          <select
            value={after}
            onChange={(event) => {
              setAfter(event.target.value);
              setOffset(0);
            }}
          >
            <option value="">Choose a comparison</option>
            {choices}
          </select>
        </label>
      </div>
      {(!before || !after) && (
        <p className="muted">
          Choose the two scans to see what was added, removed, or changed.
        </p>
      )}
      {diff.isFetching && <p role="status">Comparing snapshots…</p>}
      {(diff.error || history.error) && (
        <p role="alert">{(diff.error ?? history.error)?.message}</p>
      )}
      {diff.data && (
        <p className="muted">
          Removed observations may reflect changed coverage or missing source
          files. Check evidence before treating a finding as resolved.
        </p>
      )}
      {diff.data?.reason && <p className="notice">{diff.data.reason}</p>}
      {diff.data?.status === "complete" && before !== after && (
        <button
          onClick={() =>
            investigate(after, {
              comparisonScanId: before,
              category: "overview",
              question:
                "Explain the change counts from the selected baseline to the active snapshot. Identify uncertainty.",
            })
          }
        >
          Investigate both snapshots
        </button>
      )}
      {diff.data?.groups
        .filter((group) => group.counts.some(Boolean))
        .map((group) => (
          <section className="finding" key={group.name}>
            <h3>{groupLabels[group.name] ?? group.name}</h3>
            <p>
              {group.counts[0]} added · {group.counts[1]} removed ·{" "}
              {group.counts[2]} changed
            </p>
            <ul>
              {group.items.map((item) => (
                <li key={item.id + item.change}>
                  {item.change} · {item.label}{" "}
                  {(group.name === "nodes" ||
                    group.name === "packages" ||
                    item.nodes[0]) && (
                    <button
                      onClick={() =>
                        inspect(
                          item.change === "removed" ? before : after,
                          item.nodes[0] ?? item.id,
                        )
                      }
                    >
                      Inspect entity
                    </button>
                  )}
                  {(group.name === "systemFindings" ||
                    group.name === "nodes") && (
                    <button
                      onClick={() =>
                        investigate(
                          item.change === "removed" ? before : after,
                          {
                            ...(group.name === "systemFindings"
                              ? { systemFindingId: item.id }
                              : { nodeId: item.id }),
                            category: "diagnostic",
                            question:
                              "Explain the evidence for this change's entity in the selected snapshot.",
                          },
                        )
                      }
                    >
                      Investigate snapshot evidence
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      {diff.data?.status === "complete" && (
        <details className="unchanged-groups">
          <summary>Unchanged comparison groups</summary>
          <ul>
            {diff.data.groups
              .filter((group) => !group.counts.some(Boolean))
              .map((group) => (
                <li key={group.name}>
                  {groupLabels[group.name] ?? group.name}
                </li>
              ))}
          </ul>
        </details>
      )}
      <div className="toolbar">
        {offset > 0 && (
          <button onClick={() => setOffset(Math.max(0, offset - 20))}>
            Previous changes
          </button>
        )}
        {typeof diff.data?.next === "number" && (
          <button onClick={() => setOffset(offset + 20)}>More changes</button>
        )}
      </div>
    </section>
  );
}
