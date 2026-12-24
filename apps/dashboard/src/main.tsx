import { Component, lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  active,
  boolean,
  evidence,
  finding,
  list,
  makeApi,
  number,
  object,
  readStage,
  repository,
  scan,
  state,
  streamScan,
  string,
} from "./api.js";
import type { Api, Scan } from "./api.js";
import { InvestigateView } from "./investigate-view.js";
import { Changes, Monitoring } from "./continuous-view.js";
import { SystemView } from "./system-view.js";
import type { InvestigationFocus } from "./investigate-view.js";
import { RuntimeView } from "./runtime-view.js";
import { Theme, Icon } from "./navigation.js";
import {
  SystemIssues,
  GitReview,
  PolicyDetails,
  Locations,
} from "./review-view.js";
import { AdvancedView } from "./system-view.js";
import "./style.css";
import "./experience.css";

const GraphView = lazy(() =>
  import("./graph-view.js").then(({ GraphView }) => ({ default: GraphView })),
);

const navigation = [
  ["repositories", "Repositories"],
  ["overview", "Overview"],
  ["graph", "Architecture"],
  ["dependencies", "Dependencies"],
  ["apis", "APIs and data"],
  ["runtime", "Runtime"],
  ["diagnostics", "Diagnostics"],
  ["impact", "Impact analysis"],
  ["investigate", "Investigate"],
  ["remediation", "Remediation"],
  ["policies", "Policies"],
  ["changes", "Architecture changes"],
  ["history", "Scan history"],
  ["settings", "Settings"],
] as const;
type View = (typeof navigation)[number][0];
const readView = (): View =>
  navigation.find(([id]) => "#" + id === window.location.hash)?.[0] ??
  "repositories";
const displayDate = (timestamp: number) => new Date(timestamp).toLocaleString();
const items =
  <T,>(read: (entry: unknown) => T) =>
  (value: unknown) =>
    list(object(value).items, read);
const scanPage = (value: unknown) => {
  const data = object(value);
  return {
    items: list(data.items, scan),
    next: data.nextBefore === null ? null : number(data.nextBefore),
  };
};

class AppBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="login">
        <h1>Dashboard unavailable</h1>
        <button onClick={() => window.location.reload()}>Reload</button>
      </main>
    ) : (
      this.props.children
    );
  }
}

function Auth() {
  const [token, setToken] = useState("");
  const [draft, setDraft] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState("");
  async function connect(key: string): Promise<void> {
    setConnectionError("");
    setConnecting(true);
    try {
      await makeApi(key)("/repositories?limit=1", items(repository));
      setDraft("");
      setToken(key);
    } catch (error) {
      setConnectionError(
        error instanceof Error ? error.message : "Connection failed.",
      );
    } finally {
      setConnecting(false);
    }
  }
  const client = useMemo(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: 500 } },
      }),
    [token],
  );
  if (token)
    return (
      <QueryClientProvider client={client}>
        <Workspace
          token={token}
          exit={() => {
            window.history.replaceState(null, "");
            client.clear();
            setToken("");
          }}
        />
      </QueryClientProvider>
    );
  return (
    <main className="login">
      <section className="panel auth-panel">
        <Brand />
        <p className="eyebrow login-tag">Local architecture intelligence</p>
        <h1>Connect to your workspace</h1>
        <p className="muted">
          Use the token from your private local file. You’ll choose an
          authorized repository next. No model is required.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void connect(draft.trim());
          }}
        >
          <label>
            Local session token
            <input
              type="password"
              autoComplete="off"
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              required
            />
          </label>
          <button className="primary" disabled={connecting}>
            Connect
          </button>
        </form>
        {connectionError && (
          <>
            <p role="alert">{connectionError}</p>
            <p>
              Confirm the service is running on this port and use the current
              token file.
            </p>
          </>
        )}
        <details>
          <summary>First time here?</summary>
          <p>
            Start the built-in demo with <code>node tools/start-demo.mjs</code>{" "}
            from the built checkout. Open the private file shown by the
            launcher. Tokens stay in memory until refresh or disconnect.
          </p>
        </details>
        <Theme />
      </section>
    </main>
  );
}

function Brand() {
  return (
    <div className="brand">
      <span aria-hidden="true" className="brand-mark">
        <svg
          viewBox="0 0 24 24"
          width="24"
          height="24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        >
          <path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5" />
        </svg>
      </span>
      <strong>StackSentry</strong>
    </div>
  );
}
function Badge({ value }: { value: string }) {
  return (
    <span className={"badge " + value.toLowerCase()}>
      {value.toLowerCase()}
    </span>
  );
}

function useProgress(token: string, id: string, enabled: boolean) {
  const [progress, setProgress] = useState<{
    id: string;
    stage: string;
  } | null>(null);
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled || !id) return;
    const controller = new AbortController();
    let reconnect: number | undefined;
    const refresh = () => {
      void client.invalidateQueries({ queryKey: ["scans"] });
      void client.invalidateQueries({ queryKey: ["scan", id] });
    };
    const connect = () => {
      void streamScan(token, id, controller.signal, (event) => {
        const row = object(event);
        if (row.version !== 1 || row.scanId !== id) return;
        const status = state(row.status);
        const stage = readStage(row);
        if (stage) setProgress({ id, stage });
        if (!active(status)) refresh();
      })
        .catch(() => undefined)
        .finally(() => {
          if (!controller.signal.aborted) {
            refresh();
            reconnect = window.setTimeout(connect, 2_000);
          }
        });
    };
    connect();
    return () => {
      controller.abort();
      window.clearTimeout(reconnect);
    };
  }, [token, id, enabled, client]);
  return progress?.id === id ? progress.stage : undefined;
}

function repositoryName(path: string) {
  return path.split(/[\\/]/u).filter(Boolean).at(-1) ?? path;
}

function Workspace({ token, exit }: { token: string; exit: () => void }) {
  const api = useMemo(() => makeApi(token), [token]);
  const client = useQueryClient();
  const [view, setView] = useState(readView);
  const [navigationCollapsed, setNavigationCollapsed] = useState(false);
  const workspace = useQuery({
    queryKey: ["access"],
    queryFn: () =>
      api("/workspace", (v) => {
        const w = object(v);
        return {
          roots: list(w.roots, string),
          demo: typeof w.demo === "string" ? w.demo : null,
          git: boolean(w.enableGit),
        };
      }),
  });
  const demo = workspace.data?.demo;
  useEffect(() => {
    if (window.location.hash) document.getElementById("content")?.focus();
  }, [view]);
  const previous: unknown = window.history.state;
  const saved = (key: string) => {
    const v =
      previous && typeof previous === "object"
        ? (Reflect.get(previous, key) as unknown)
        : null;
    return typeof v === "string" && /^[0-9a-f-]{36}$/u.test(v) ? v : "";
  };
  const [repo, setRepo] = useState(() => saved("repo"));
  const [selected, setSelected] = useState(() => saved("scan"));
  const [focus, setFocus] = useState("");
  const [detailedScan, setDetailedScan] = useState("");
  const [findingFocus, setFindingFocus] = useState("");
  const [questionFocus, setQuestionFocus] = useState<
    (InvestigationFocus & { scanId: string }) | undefined
  >();
  const [path, setPath] = useState("");
  const [repoPage, setRepoPage] = useState(0);
  const [cursor, setCursor] = useState<number | null>(null);
  useEffect(() => {
    const read = () => setView(readView());
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const go = (next: View) => {
    setView(next);
    window.location.hash = next;
  };
  const repositories = useQuery({
    queryKey: ["repositories", repoPage],
    queryFn: () =>
      api(`/repositories?limit=50&offset=${repoPage * 50}`, items(repository)),
  });
  const repoId = repo || repositories.data?.[0]?.id || "";
  const registration = useQuery({
    queryKey: ["repository", repoId],
    enabled: !!repoId,
    queryFn: () => api(`/repositories/${repoId}`, repository),
  });
  const history = useQuery({
    queryKey: ["scans", repoId, cursor],
    enabled: !!repoId,
    queryFn: () =>
      api(
        `/scans?repositoryId=${repoId}&limit=30${cursor === null ? "" : `&before=${cursor}`}`,
        scanPage,
      ),
    refetchInterval: (query) =>
      query.state.data?.items.some((item) => active(item.status))
        ? 1500
        : false,
  });
  const scanId = selected || history.data?.items[0]?.id || "";
  const chosen = useQuery({
    queryKey: ["scan", scanId],
    enabled: !!scanId,
    queryFn: () => api(`/scans/${scanId}`, scan),
    refetchInterval: (query) =>
      query.state.data && active(query.state.data.status) ? 1200 : false,
  });
  const job =
    chosen.data?.repositoryId === repoId && registration.data
      ? chosen.data
      : undefined;
  useEffect(() => {
    if (job) window.history.replaceState({ repo: repoId, scan: job.id }, "");
  }, [job, repoId, view]);
  useEffect(() => {
    if (registration.error && repo) {
      setRepo("");
      setSelected("");
    } else if (chosen.error && selected) setSelected("");
  }, [registration.error, repo, chosen.error, selected]);
  const inFlight =
    history.data?.items.find(({ status }) => active(status)) ??
    (job && active(job.status) ? job : undefined);
  const stage = useProgress(token, inFlight?.id ?? "", !!inFlight);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["repositories"] });
    void client.invalidateQueries({ queryKey: ["scans"] });
    void client.invalidateQueries({ queryKey: ["scan"] });
  };
  const selectRepo = (id: string) => {
    setRepo(id);
    setSelected("");
    setCursor(null);
    setFocus("");
    setFindingFocus("");
    setQuestionFocus(undefined);
  };
  const add = useMutation({
    mutationFn: () =>
      api("/repositories", repository, {
        method: "POST",
        body: JSON.stringify({ root: path.trim() }),
      }),
    onSuccess: (result) => {
      selectRepo(result.id);
      setPath("");
      refresh();
    },
  });
  const start = useMutation({
    mutationFn: (mode: "full" | "incremental") =>
      api("/scans", scan, {
        method: "POST",
        body: JSON.stringify({ repositoryId: repoId, mode }),
      }),
    onSuccess: (result) => {
      setCursor(null);
      setSelected(result.id);
      setFocus("");
      setFindingFocus("");
      setQuestionFocus(undefined);
      refresh();
      go("overview");
    },
  });
  const tryDemo = useMutation({
    mutationFn: async () => {
      if (!demo) throw new Error("Start the local demo service first.");
      const r =
        repositories.data?.find((item) => item.root === demo) ??
        (await api("/repositories", repository, {
          method: "POST",
          body: JSON.stringify({ root: demo }),
        }));
      selectRepo(r.id);
      return api("/scans", scan, {
        method: "POST",
        body: JSON.stringify({ repositoryId: r.id, mode: "full" }),
      });
    },
    onSuccess: (result) => {
      setSelected(result.id);
      refresh();
      go("overview");
    },
  });
  const cancel = useMutation({
    mutationFn: (id: string) =>
      api(`/scans/${id}/cancel`, scan, { method: "POST" }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (target: { id: string; kind: "repositories" | "scans" }) =>
      api(`/${target.kind}/${target.id}`, () => null, { method: "DELETE" }),
    onSuccess: (_result, target) => {
      if (target.kind === "repositories") selectRepo("");
      else if (target.id === scanId) setSelected("");
      refresh();
    },
  });
  const submitRepo = (event: FormEvent) => {
    event.preventDefault();
    add.mutate();
  };
  const selectedTitle = navigation.find(([id]) => id === view)?.[1];
  const canRead = job?.status === "COMPLETED" || job?.status === "PARTIAL";
  const investigate = (selection: InvestigationFocus) => {
    if (!job) return;
    setSelected(job.id);
    setQuestionFocus({ ...selection, scanId: job.id });
    go("investigate");
  };
  const openSystem = (systemFindingId: string) =>
    investigate({
      systemFindingId,
      category: "remediation",
      question:
        "Explain this finding, consider alternative explanations and suggest a correction supported by the snapshot.",
    });
  const errors = [
    tryDemo.error,
    workspace.error,
    repositories.error,
    registration.error,
    history.error,
    chosen.error,
    add.error,
    start.error,
    cancel.error,
    remove.error,
  ];
  return (
    <div className={navigationCollapsed ? "shell nav-collapsed" : "shell"}>
      <a
        className="skip"
        href="#content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("content")?.focus();
        }}
      >
        Skip to workspace
      </a>
      <aside className="sidebar">
        <div className="sidebar-heading">
          <Brand />
          <button
            className="sidebar-toggle"
            aria-label={
              navigationCollapsed ? "Expand navigation" : "Collapse navigation"
            }
            aria-controls="workspace-navigation"
            aria-expanded={!navigationCollapsed}
            onClick={() => setNavigationCollapsed((current) => !current)}
          >
            {navigationCollapsed ? "›" : "‹"}
          </button>
        </div>
        <nav id="workspace-navigation" aria-label="Workspace">
          {navigation.map(([id, label]) => (
            <a
              key={id}
              href={"#" + id}
              data-section={
                id === "repositories"
                  ? "Workspace"
                  : id === "graph"
                    ? "Explore"
                    : id === "diagnostics"
                      ? "Review"
                      : id === "history"
                        ? "Manage"
                        : undefined
              }
              aria-label={label}
              title={label}
              aria-current={view === id ? "page" : undefined}
              onClick={() => setFocus("")}
            >
              <Icon name={id} />
              <span className="nav-label">{label}</span>
            </a>
          ))}
        </nav>
        <Theme />
        <div className="session">
          <span className="session-label">
            <i /> Local session
          </span>
          <button aria-label="Disconnect" title="Disconnect" onClick={exit}>
            {navigationCollapsed ? "↪" : "Disconnect"}
          </button>
        </div>
      </aside>
      <main id="content" className="workspace" tabIndex={-1}>
        <header className="page-head">
          <div>
            <div className="crumb">
              <a href="#repositories">Workspace</a> /{" "}
              {registration.data
                ? repositoryName(registration.data.root)
                : "Local"}{" "}
              {demo && registration.data?.root === demo && (
                <span className="badge">Synthetic demo</span>
              )}
            </div>
            <h1>{selectedTitle}</h1>
          </div>
          <div className="row">
            <button
              className="primary"
              disabled={!repoId || start.isPending || !!inFlight}
              onClick={() => start.mutate("full")}
            >
              Start scan
            </button>
            <button
              disabled={!repoId || start.isPending || !!inFlight}
              onClick={() => start.mutate("incremental")}
            >
              Incremental scan
            </button>
          </div>
        </header>
        {registration.data && (
          <div className="repository-strip">
            <label className="repository-picker">
              Repository
              <select
                value={repoId}
                onChange={(event) => selectRepo(event.target.value)}
              >
                {(repositories.data?.some((entry) => entry.id === repoId)
                  ? repositories.data
                  : [registration.data, ...(repositories.data ?? [])]
                ).map((entry) => (
                  <option key={entry.id} value={entry.id} title={entry.root}>
                    {repositoryName(entry.root)}
                  </option>
                ))}
              </select>
            </label>
            {job && (
              <>
                <label className="repository-picker">
                  Snapshot
                  <select
                    aria-label="Snapshot"
                    value={scanId}
                    onChange={(e) => {
                      setSelected(e.target.value);
                      setFocus("");
                      setQuestionFocus(undefined);
                      setFindingFocus("");
                    }}
                  >
                    {(history.data?.items.some((s) => s.id === scanId)
                      ? history.data.items
                      : [job, ...(history.data?.items ?? [])]
                    ).map((s) => (
                      <option key={s.id} value={s.id}>
                        {displayDate(s.createdAt)} · {s.status.toLowerCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <Badge value={job.status} />
                {(cursor !== null || history.data?.items[0]?.id !== job.id) && (
                  <strong>Historical snapshot</strong>
                )}
              </>
            )}
            {!job && !history.isLoading && (
              <span className="muted">
                Start a full scan to create a snapshot.
              </span>
            )}
          </div>
        )}
        {view === "repositories" && registration.data && (
          <Monitoring
            key={repoId}
            api={api}
            repo={repoId}
            open={(id) => {
              setSelected(id);
              setFocus("");
              setFindingFocus("");
              go("overview");
            }}
          />
        )}
        {view === "changes" && repoId && (
          <GitReview
            key={"git:" + repoId}
            repo={repoId}
            api={api}
            enabled={!!workspace.data?.git}
          />
        )}
        {view === "changes" && repoId && (
          <Changes
            key={"changes:" + repoId}
            api={api}
            repo={repoId}
            inspect={(id, node) => {
              setSelected(id);
              setFocus(node);
              go("graph");
            }}
            investigate={(scanId, context) => {
              setSelected(scanId);
              setQuestionFocus({ ...context, scanId });
              go("investigate");
            }}
          />
        )}
        {inFlight && (
          <div className="notice statusbar" role="status">
            <span>
              <strong>
                {inFlight.status === "QUEUED" ? "Scan queued" : "Scan running"}
              </strong>
              {stage ? " · " + stage : ""}
            </span>
            <button
              disabled={cancel.isPending}
              onClick={() => cancel.mutate(inFlight.id)}
            >
              Cancel scan
            </button>
          </div>
        )}
        {errors.map(
          (error, index) =>
            error && (
              <p className="error" key={index} role="alert">
                {error.message}
              </p>
            ),
        )}
        {view === "repositories" && (
          <>
            {demo && (
              <section className="panel demo">
                <h2>Synthetic system demo</h2>
                <p>
                  Explore a web app, an API and a Compose port mismatch in a
                  temporary copy. The local service discards the demo on
                  shutdown.
                </p>
                <button
                  className="primary"
                  disabled={tryDemo.isPending || !!inFlight}
                  onClick={() => tryDemo.mutate()}
                >
                  Register and scan demo
                </button>
              </section>
            )}
            <section className="panel">
              <h2>Register a local repository</h2>
              <p className="muted">
                Choose a directory under an allowed root. Registration stores
                the path locally. Starting a scan authorizes bounded static
                inspection.
              </p>
              <form className="row register" onSubmit={submitRepo}>
                <label>
                  Absolute repository path
                  <input
                    required
                    value={path}
                    onChange={(event) => setPath(event.target.value)}
                    placeholder="Path on this computer"
                  />
                </label>
                <button
                  className="primary"
                  disabled={add.isPending || !path.trim()}
                >
                  Register repository
                </button>
              </form>
            </section>
            <section className="panel">
              <h2>Registered repositories</h2>
              {repositories.isPending && (
                <p role="status">Loading repositories…</p>
              )}
              {repositories.data?.length === 0 && (
                <p className="muted">
                  No repositories on this page. Register a path under an
                  authorized root to begin.
                </p>
              )}
              {repositories.data?.map((entry) => (
                <div className="repo-row" key={entry.id}>
                  <button
                    className="repo-select"
                    aria-pressed={repoId === entry.id}
                    onClick={() => selectRepo(entry.id)}
                  >
                    {repositoryName(entry.root)}
                  </button>
                  <details className="repo-path">
                    <summary>Path</summary>
                    <code>{entry.root}</code>
                  </details>
                  <button
                    disabled={remove.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Remove this registration and its stored scans? Source files will be kept.",
                        )
                      )
                        remove.mutate({ id: entry.id, kind: "repositories" });
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <div className="toolbar">
                <button
                  disabled={!repoPage}
                  onClick={() => setRepoPage(repoPage - 1)}
                >
                  Previous
                </button>
                <button
                  disabled={(repositories.data?.length ?? 0) < 50}
                  onClick={() => setRepoPage(repoPage + 1)}
                >
                  Next
                </button>
              </div>
            </section>
          </>
        )}
        {view === "overview" &&
          (job ? (
            <Overview key={job.id} open={openSystem} api={api} job={job} />
          ) : (
            <Empty />
          ))}
        {(view === "apis" || view === "policies") &&
          (job && canRead ? (
            <>
              {view === "policies" && (
                <PolicyDetails key={job.id} api={api} id={job.id} />
              )}
              <section className="panel">
                <AdvancedView
                  key={job.id + view}
                  api={api}
                  prefix={"/scans/" + job.id + "/system"}
                  initial={view === "apis" ? "endpoint" : "policy"}
                />
              </section>
            </>
          ) : (
            <Empty job={job} />
          ))}
        {(view === "diagnostics" || view === "remediation") &&
          canRead &&
          job && (
            <SystemIssues
              key={job.id + view}
              api={api}
              id={job.id}
              mode={view}
              open={openSystem}
            />
          )}
        {view === "remediation" && (!job || !canRead) && <Empty job={job} />}
        {view === "remediation" && canRead && (
          <section className="panel">
            <h2>Isolated changes only</h2>
            <p>
              Open a port finding, inspect the evidence, then review the
              proposed diff. Explicit approval applies only to the temporary
              inputs. Compare static results and retain or roll back the
              isolated copy.
            </p>
          </section>
        )}
        {(view === "graph" || view === "dependencies" || view === "impact") &&
          (canRead && job ? (
            <>
              {view === "graph" && (
                <div className="toolbar">
                  <button
                    aria-pressed={!focus && detailedScan !== job.id}
                    onClick={() => {
                      setFocus("");
                      setDetailedScan("");
                    }}
                  >
                    System view
                  </button>
                  <button
                    aria-pressed={!!focus || detailedScan === job.id}
                    onClick={() => setDetailedScan(job.id)}
                  >
                    Detailed graph
                  </button>
                </div>
              )}
              {view === "graph" && !focus && detailedScan !== job.id ? (
                <SystemView
                  key={job.id}
                  api={api}
                  scanId={job.id}
                  inspect={(id) => setFocus(id)}
                  investigateEntity={(id) =>
                    investigate({
                      systemEntityId: id,
                      category: "dependency",
                      question:
                        "Explain this component and its role in the stored architecture.",
                    })
                  }
                  investigateCommunication={(id) =>
                    investigate({
                      systemRelationshipId: id,
                      category: "api",
                      question:
                        "Explain this communication relationship and its supporting evidence.",
                    })
                  }
                  investigateFinding={(id) =>
                    investigate({
                      systemFindingId: id,
                      category: "remediation",
                      question:
                        "Explain this finding, consider alternative explanations and suggest a correction supported by the snapshot.",
                    })
                  }
                />
              ) : (
                <Suspense
                  fallback={<p role="status">Loading architecture explorer…</p>}
                >
                  <GraphView
                    key={job.id}
                    api={api}
                    scanId={job.id}
                    focus={focus}
                    mode={view}
                    investigate={(nodeId, category, question) =>
                      investigate({ nodeId, category, question })
                    }
                  />
                </Suspense>
              )}
            </>
          ) : (
            <Empty job={job} />
          ))}
        {view === "diagnostics" &&
          (canRead && job ? (
            <Diagnostics
              key={job.id + ":" + findingFocus}
              api={api}
              id={job.id}
              focus={findingFocus}
              clearFocus={() => setFindingFocus("")}
              investigate={(findingId, category, question) =>
                investigate({ findingId, category, question })
              }
              inspect={(id) => {
                setFocus(id);
                go("graph");
              }}
            />
          ) : (
            <Empty job={job} />
          ))}
        {view === "investigate" &&
          (canRead && job ? (
            <InvestigateView
              key={job.id}
              api={api}
              scanId={job.id}
              focus={
                questionFocus?.scanId === job.id ? questionFocus : undefined
              }
              inspectNode={(id) => {
                setFocus(id);
                go("graph");
              }}
              inspectFinding={(id) => {
                setFindingFocus(id);
                go("diagnostics");
              }}
            />
          ) : (
            <Empty job={job} />
          ))}
        {view === "runtime" &&
          (job?.status === "COMPLETED" ? (
            <RuntimeView key={job.id} api={api} job={job} />
          ) : (
            <p>Select a completed scan first.</p>
          ))}
        {view === "history" && (
          <section className="panel">
            <h2>Stored scans</h2>
            {history.isPending && repoId && (
              <p role="status">Loading history…</p>
            )}
            {history.data?.items.length === 0 && (
              <p className="muted">
                No stored scans for this repository on this page.
              </p>
            )}
            {history.data?.items.map((item) => (
              <div className="history-row" key={item.id}>
                <div>
                  <strong>{displayDate(item.createdAt)}</strong>
                  <small>{item.id}</small>
                </div>
                <Badge value={item.status} />
                <button
                  onClick={() => {
                    setSelected(item.id);
                    setFocus("");
                    setFindingFocus("");
                    setQuestionFocus(undefined);
                    go("overview");
                  }}
                >
                  Open scan
                </button>
                <button
                  disabled={active(item.status) || remove.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Delete this stored scan and its snapshot?",
                      )
                    )
                      remove.mutate({ id: item.id, kind: "scans" });
                  }}
                >
                  Delete scan
                </button>
              </div>
            ))}
            <div className="toolbar">
              <button
                disabled={cursor === null}
                onClick={() => setCursor(null)}
              >
                Newest scans
              </button>
              <button
                disabled={history.data?.next == null}
                onClick={() => setCursor(history.data?.next ?? null)}
              >
                Older scans
              </button>
            </div>
          </section>
        )}
        {view === "settings" && (
          <section className="panel">
            <h2>Local access</h2>
            <details>
              <summary>
                Authorized roots ({workspace.data?.roots.length ?? 0})
              </summary>
              {workspace.data?.roots.map((root) => (
                <p key={root}>
                  <code>{root}</code>
                </p>
              ))}
            </details>
            <h3>Analysis and retention</h3>
            <p>
              At most 2,000 sources per scan. Delete individual snapshots in{" "}
              <a href="#history">history</a> or remove a registration in the
              workspace. Monitoring is opt-in per repository.
            </p>
            <h3>AI and disclosure</h3>
            <p>
              Configure the service provider at startup. Check availability in{" "}
              <a href="#investigate">Investigate</a>. Hosted evidence requires
              approval of the exact payload. Git comparison is{" "}
              {workspace.data?.git ? "enabled with explicit consent" : "off"}.
            </p>
            <p>
              Repository roots and storage location are configured when the
              local API starts.
            </p>
            <button onClick={exit}>Disconnect session</button>
          </section>
        )}
      </main>
    </div>
  );
}
function Empty({ job }: { job?: Scan | undefined }) {
  return (
    <section className="panel empty">
      <h2>{job ? "No snapshot available" : "No scan selected"}</h2>
      <p className="muted">
        {job
          ? job.status === "FAILED"
            ? "The scan failed."
            : job.status === "CANCELLED"
              ? "The scan was cancelled."
              : `The scan is ${job.status.toLowerCase()}.`
          : "Select a repository and start a scan, or open an existing scan from history."}
      </p>
    </section>
  );
}

function Overview({
  api,
  job,
  open,
}: {
  api: Api;
  job: Scan;
  open: (id: string) => void;
}) {
  const report = useQuery({
    queryKey: ["report", job.id],
    enabled: job.status === "COMPLETED" || job.status === "PARTIAL",
    queryFn: () =>
      api(`/scans/${job.id}/report`, (value) => {
        const wrapper = object(value);
        if (wrapper.schemaVersion !== 1)
          throw new Error("Unsupported report schema.");
        const data = object(wrapper.report);
        const profile = object(data.profile);
        const stats = object(profile.statistics);
        const summary = data.graphSummary ? object(data.graphSummary) : null;
        const sourceStats = data.staticAnalysis
          ? object(object(data.staticAnalysis).statistics)
          : null;
        const cacheValue = data.staticAnalysis
          ? object(data.staticAnalysis).cache
          : undefined;
        const cache = cacheValue ? object(cacheValue) : null;
        const diagnosticStats = data.diagnosticsSummary
          ? object(object(data.diagnosticsSummary).statistics)
          : null;
        const severity = diagnosticStats
          ? object(diagnosticStats.severity)
          : null;
        return {
          files: number(stats.filesDiscovered),
          packages: number(profile.packageCount),
          parsed: sourceStats ? number(sourceStats.parsed) : 0,
          mode: data.mode === "incremental" ? "Incremental" : "Full",
          cache: cache && {
            parsed: number(cache.newlyParsed),
            reused: number(cache.reused),
            removed: number(cache.removedFromInventory),
            misses: Object.entries(object(cache.misses)).map(
              ([key, amount]) => [key, number(amount)] as const,
            ),
          },
          nodes: summary ? number(summary.nodes) : 0,
          edges: summary ? number(summary.edges) : 0,
          findings: diagnosticStats ? number(diagnosticStats.findings) : 0,
          duration: number(data.durationMs),
          warnings: number(data.warningCount),
          severity: severity
            ? ["info", "warning", "error"].map(
                (key) => [key, number(severity[key])] as const,
              )
            : [],
          warningCodes: list(data.warnings, (entry) =>
            string(object(entry).code),
          ),
          languages: list(profile.languages, (entry) => {
            const item = object(entry);
            return { syntax: string(item.syntax), files: number(item.files) };
          }),
          technologies: list(profile.technologies, (entry) => {
            const item = object(entry);
            return {
              name: string(item.technology),
              strength: string(item.strength),
            };
          }),
          stages: list(data.stages, (entry) => {
            const item = object(entry);
            return { name: string(item.stage), status: string(item.status) };
          }),
        };
      }),
  });
  const runtime = useQuery({
    queryKey: ["/runtime/" + job.id + "/sessions"],
    gcTime: 0,
    enabled: job.status === "COMPLETED",
    queryFn: () =>
      api("/runtime/" + job.id + "/sessions", (v) =>
        list(object(v).items, string),
      ),
  });
  const values = report.data;
  return (
    <>
      {job.failureCode && (
        <p role="alert">
          <code>{job.failureCode}</code> · Check directory access and retry a
          full scan.
        </p>
      )}
      {job.status === "PARTIAL" && (
        <p className="notice" role="status">
          This scan is incomplete. Counts and findings reflect the retained
          evidence.
        </p>
      )}
      {report.fetchStatus === "fetching" && !values && (
        <p role="status">Loading scan report…</p>
      )}
      {report.error && <p role="alert">{report.error.message}</p>}
      {!values && !report.error && report.fetchStatus === "idle" && (
        <Empty job={job} />
      )}
      {values && (
        <>
          <div className="metrics">
            {[
              ["Files", values.files],
              ["Parsed source", values.parsed],
              ["Packages", values.packages],
              ["Graph nodes", values.nodes],
              ["Relationships", values.edges],
              ["Source findings", values.findings],
            ].map(([label, value]) => (
              <div className="panel metric" key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <SystemIssues mode="overview" api={api} id={job.id} open={open} />
          <div className="overview-actions">
            <button
              onClick={() => {
                window.location.hash = "graph";
              }}
            >
              Explore architecture →
            </button>
            <button
              onClick={() => {
                window.location.hash = "diagnostics";
              }}
            >
              Review diagnostics
            </button>
            <button
              onClick={() => {
                window.location.hash = "changes";
              }}
            >
              Compare snapshots
            </button>
            {runtime.data && (
              <button
                onClick={() => {
                  window.location.hash = "runtime";
                }}
              >
                {runtime.data.length} runtime sessions
              </button>
            )}
          </div>
          {!values.parsed && (
            <p className="notice">
              {values.files
                ? "No supported JavaScript or TypeScript source was parsed. Check file types and scan limits."
                : "This inventory is empty. Check the selected directory and ignore rules."}
            </p>
          )}
          <div className="columns">
            {values.cache && (
              <section className="panel">
                <h2>Source analysis</h2>
                <p>
                  {values.mode} scan · {values.duration.toFixed(1)} ms
                </p>
                <p>Newly parsed files: {values.cache.parsed}</p>
                <p>Reused source observations: {values.cache.reused}</p>
                <p>
                  Cache entries removed from inventory: {values.cache.removed}
                </p>
                <details>
                  <summary>Cache misses</summary>
                  <ul>
                    {values.cache.misses.map(([reason, amount]) => (
                      <li key={reason}>
                        {reason}: {amount}
                      </li>
                    ))}
                  </ul>
                </details>
              </section>
            )}
            <section className="panel">
              <h2>Language inventory</h2>
              {values.languages.length === 0 && (
                <p className="muted">No classified languages.</p>
              )}
              {values.languages.map(({ syntax, files }) => (
                <div className="detail-row" key={syntax}>
                  <span>{syntax}</span>
                  <strong>
                    {files} {files === 1 ? "file" : "files"}
                  </strong>
                </div>
              ))}
            </section>
            <section className="panel">
              <h2>Declared technologies</h2>
              {values.technologies.length === 0 && (
                <p className="muted">No technology declarations detected.</p>
              )}
              {values.technologies.map(({ name, strength }, index) => (
                <div className="detail-row" key={name + String(index)}>
                  <span>{name}</span>
                  <span className="muted">{strength}</span>
                </div>
              ))}
            </section>
            <section className="panel">
              <h2>Execution stages</h2>
              <p>
                {values.duration.toFixed(1)} ms · {values.warnings} warnings
              </p>
              {values.stages.map(({ name, status }) => (
                <div key={name} className="detail-row">
                  <span>{name}</span>
                  <Badge value={status} />
                </div>
              ))}
              {values.severity.map(([key, count]) => (
                <div className="detail-row" key={key}>
                  <span>{key} findings</span>
                  <strong>{count}</strong>
                </div>
              ))}
              {values.warningCodes.length > 0 && (
                <p className="path muted">
                  {[...new Set(values.warningCodes)].join(", ")}
                </p>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}

function Diagnostics({
  api,
  id,
  inspect,
  focus,
  clearFocus,
  investigate,
}: {
  api: Api;
  id: string;
  inspect: (nodeId: string) => void;
  focus: string;
  clearFocus: () => void;
  investigate: (id: string, category: string, question: string) => void;
}) {
  const [severity, setSeverity] = useState("");
  const [certainty, setCertainty] = useState("");
  const [term, setTerm] = useState("");
  const [rule, setRule] = useState("");
  const [offset, setOffset] = useState(0);
  const page = useQuery({
    queryKey: ["findings", id, severity, certainty, offset, focus],
    queryFn: () =>
      api(
        `/scans/${id}/findings?offset=${offset}&limit=25${severity ? "&severity=" + severity : ""}${certainty ? "&certainty=" + certainty : ""}${focus ? "&findingId=" + encodeURIComponent(focus) : ""}`,
        (value) => {
          const data = object(value);
          return {
            total: number(data.total),
            items: list(data.items, finding),
            evidence: list(data.evidence, evidence),
            truncated: boolean(data.evidenceTruncated),
          };
        },
      ),
  });
  const locations = new Map(
    page.data?.evidence.map((entry) => [entry.id, entry.location]),
  );
  const visible = page.data?.items.filter(
    (item) =>
      (!rule || item.ruleId === rule) &&
      [
        item.title,
        item.description,
        item.ruleId,
        ...item.entities,
        ...item.evidence.map((e) => locations.get(e)),
      ]
        .join(" ")
        .toLowerCase()
        .includes(term.toLowerCase()),
  );
  return (
    <section className="panel">
      <h2>Source diagnostics</h2>
      {focus && <button onClick={clearFocus}>Back to all findings</button>}
      <div className="toolbar filters">
        <label>
          Severity
          <select
            value={severity}
            onChange={(event) => {
              setSeverity(event.target.value);
              setOffset(0);
              setRule("");
            }}
          >
            <option value="">All severities</option>
            {["info", "warning", "error"].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Certainty
          <select
            value={certainty}
            onChange={(event) => {
              setCertainty(event.target.value);
              setOffset(0);
              setRule("");
            }}
          >
            <option value="">All certainty</option>
            {["advisory", "supported", "observed"].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Rule
          <select
            value={rule}
            onChange={(event) => setRule(event.target.value)}
          >
            <option value="">All rules on page</option>
            {[...new Set(page.data?.items.map((row) => row.ruleId))].map(
              (name) => (
                <option key={name}>{name}</option>
              ),
            )}
          </select>
        </label>
        <label>
          Search this page
          <input
            value={term}
            onChange={(event) => setTerm(event.target.value)}
          />
        </label>
      </div>
      {page.isPending && <p role="status">Loading findings…</p>}
      {page.error && <p role="alert">{page.error.message}</p>}
      {visible?.length === 0 && (
        <p className="muted">No findings match this page and filter.</p>
      )}
      {visible?.map((item) => (
        <details
          key={item.id}
          className="finding"
          open={focus === item.id || undefined}
        >
          <summary>
            <Badge value={item.severity} /> <Badge value={item.certainty} />{" "}
            {item.title}
          </summary>
          <p>{item.description}</p>
          <p>{item.recommendation}</p>
          <p className="muted">{item.limitations.join(" ")}</p>
          <h3>Source evidence</h3>
          <Locations
            items={item.evidence
              .map((ref) => locations.get(ref))
              .filter((location) => location !== undefined)}
          />
          {page.data?.truncated && (
            <p className="muted">Evidence is bounded for this page.</p>
          )}
          <div className="row">
            <button
              onClick={() =>
                investigate(
                  item.id,
                  "diagnostic",
                  "Explain the selected finding and its possible cause.",
                )
              }
            >
              Explain this finding
            </button>
            <button
              onClick={() =>
                investigate(
                  item.id,
                  "remediation",
                  "Suggest a read-only remediation plan for the selected finding.",
                )
              }
            >
              Plan remediation
            </button>
            {item.entities.map((entity, index) => (
              <button key={entity} onClick={() => inspect(entity)}>
                Inspect entity {index + 1}
              </button>
            ))}
          </div>
        </details>
      ))}
      <div className="toolbar">
        <span>{page.data?.total ?? 0} matching findings</span>
        <button
          disabled={!offset}
          onClick={() => {
            setOffset(offset - 25);
            setRule("");
          }}
        >
          Previous
        </button>
        <button
          disabled={offset + 25 >= (page.data?.total ?? 0)}
          onClick={() => {
            setOffset(offset + 25);
            setRule("");
          }}
        >
          Next
        </button>
      </div>
    </section>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Dashboard root unavailable.");
createRoot(root).render(
  <AppBoundary>
    <Auth />
  </AppBoundary>,
);
