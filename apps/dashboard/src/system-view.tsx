import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { boolean, evidence, list, number, object, string } from "./api.js";
import type { Api } from "./api.js";

function entity(value: unknown) {
  const item = object(value);
  return {
    id: string(item.id),
    kind: string(item.kind),
    label: string(item.label),
    graphId: typeof item.graphId === "string" ? item.graphId : undefined,
  };
}
function coordinates(value: unknown) {
  const item = object(value);
  return (
    string(item.file) +
    ":" +
    String(number(item.line)) +
    ":" +
    String(number(item.column))
  );
}
function locations(
  data: Record<string, unknown>,
  field: string,
  source: string,
) {
  return [
    ...list(data[field], coordinates),
    ...list(data[source], (item) => evidence(item).location),
  ];
}
function paging(data: Record<string, unknown>) {
  return data.next === null ? null : number(data.next);
}

export function SystemView({
  api,
  scanId,
  inspect,
  investigateFinding,
  investigateEntity,
  investigateCommunication,
}: {
  api: Api;
  scanId: string;
  inspect: (id: string) => void;
  investigateFinding: (id: string) => void;
  investigateEntity: (id: string) => void;
  investigateCommunication: (id: string) => void;
}) {
  const [trail, setTrail] = useState([{ id: "system", label: "System" }]);
  const [offset, setOffset] = useState(0);
  const [edgeOffset, setEdgeOffset] = useState(0);
  const [findingOffset, setFindingOffset] = useState(0);
  const [finding, setFinding] = useState("");
  const [file, setFile] = useState("");
  const current = trail.at(-1)?.id ?? "system";
  const prefix = "/scans/" + scanId + "/system";
  const system = useQuery({
    queryKey: ["system", scanId, current, offset],
    retry: false,
    queryFn: () =>
      api(
        prefix + "?parent=" + encodeURIComponent(current) + "&offset=" + offset,
        (value) => {
          const data = object(value);
          return {
            status: string(data.status),
            parent: entity(data.parent),
            entities: number(data.entityCount),
            relationships: number(data.relationshipCount),
            findings: number(data.findingCount),
            warnings: list(data.warnings, string),
            next: paging(data),
            locations: locations(data, "sources", "evidence"),
            children: list(data.items, (entry) => ({
              ...entity(entry),
              expandable: boolean(object(entry).expandable),
            })),
          };
        },
      ),
  });
  const relationships = useQuery({
    queryKey: ["system-relationships", scanId, current, edgeOffset],
    enabled: !!system.data,
    queryFn: () =>
      api(
        prefix +
          "/relationships?offset=" +
          edgeOffset +
          (current === "system"
            ? ""
            : "&entity=" + encodeURIComponent(current)),
        (value) => {
          const data = object(value);
          return {
            next: paging(data),
            items: list(data.items, (entry) => {
              const edge = object(entry);
              return {
                id: string(edge.id),
                kind: string(edge.kind),
                certainty: string(edge.certainty),
                from: string(edge.fromLabel),
                to: string(edge.toLabel),
                count: number(edge.count),
              };
            }),
          };
        },
      ),
  });
  const findings = useQuery({
    queryKey: ["system-findings", scanId, findingOffset],
    enabled: !!system.data?.findings,
    queryFn: () =>
      api(prefix + "/findings?offset=" + findingOffset, (value) => {
        const data = object(value);
        return {
          next: paging(data),
          items: list(data.items, (entry) => {
            const item = object(entry);
            return {
              id: string(item.id),
              title: string(item.title),
              certainty: string(item.certainty),
              rule: string(item.ruleId),
            };
          }),
        };
      }),
  });
  const context = useQuery({
    queryKey: ["system-context", scanId, finding],
    enabled: !!finding,
    queryFn: () =>
      api(
        prefix + "/context?finding=" + encodeURIComponent(finding),
        (value) => {
          const data = object(value);
          return {
            guidance: string(object(data.finding).investigation),
            limitations: list(data.limitations, string),
            entities: list(data.entities, entity),
            locations: locations(data, "configuration", "source"),
            related: list(data.related, (item) => string(object(item).title)),
            impact:
              data.potentialImpact === undefined
                ? undefined
                : list(data.potentialImpact, (item) => string(object(item).id)),
          };
        },
      ),
  });
  const infrastructure = useQuery({
    queryKey: ["system-infrastructure", scanId, file],
    enabled: !!system.data,
    queryFn: () =>
      api(
        prefix +
          "/infrastructure" +
          (file ? "?file=" + encodeURIComponent(file) : ""),
        (value) => {
          const data = object(value);
          const deployment =
            data.deployment === undefined ? undefined : object(data.deployment);
          const dockerfile =
            data.dockerfile === undefined ? undefined : object(data.dockerfile);
          const selected =
            data.selected === undefined ? undefined : object(data.selected);
          return {
            files: list(data.files, string),
            selection: selected ? string(selected.status) : undefined,
            bindings: selected
              ? list(selected.services, (value) => {
                  const service = object(value);
                  return {
                    name: string(service.name),
                    association: string(service.association),
                    module:
                      typeof service.moduleLabel === "string"
                        ? service.moduleLabel
                        : undefined,
                    mode: string(service.networkMode),
                    networks: list(service.networks, string),
                  };
                })
              : [],
            services: deployment
              ? list(deployment.services, (value) => {
                  const item = object(value);
                  return {
                    name: string(item.name),
                    location: coordinates(item.position),
                    image:
                      typeof item.image === "string" ? item.image : undefined,
                    profiles: list(item.profiles, string),
                    networks: list(item.networks, string),
                    aliases:
                      item.networkAliases === undefined
                        ? []
                        : list(item.networkAliases, (value) => {
                            const alias = object(value);
                            return (
                              string(alias.alias) +
                              " on " +
                              string(alias.network)
                            );
                          }),
                    environment: list(item.environment, string),
                    environmentFiles: number(item.environmentFiles),
                    ports: list(item.ports, (value) => {
                      const port = object(value);
                      return {
                        target: number(port.target),
                        protocol: string(port.protocol),
                        published:
                          typeof port.published === "number"
                            ? port.published
                            : undefined,
                        host:
                          typeof port.host === "string" ? port.host : undefined,
                      };
                    }),
                  };
                })
              : [],
            stages: dockerfile
              ? list(dockerfile.stages, (value) => {
                  const stage = object(value);
                  return {
                    name:
                      typeof stage.name === "string"
                        ? stage.name
                        : "Build stage",
                    location: coordinates(stage.position),
                    image:
                      typeof stage.image === "string" ? stage.image : undefined,
                    command: boolean(stage.command),
                    entrypoint: boolean(stage.entrypoint),
                    exposed: list(stage.exposed, (entry) =>
                      number(object(entry).port),
                    ),
                  };
                })
              : [],
          };
        },
      ),
  });
  function navigate(next: typeof trail) {
    setTrail(next);
    setOffset(0);
    setEdgeOffset(0);
  }
  if (system.isPending)
    return <p role="status">Loading system architecture…</p>;
  if (!system.data)
    return (
      <p className="notice">
        System architecture is unavailable for this scan. Open the detailed
        graph to inspect its stored data.
      </p>
    );
  const model = system.data;
  return (
    <>
      <section className="panel system-panel">
        <div className="system-heading">
          <h2>System architecture</h2>
          <div className="system-totals">
            <span>
              <strong>{model.entities}</strong> entities
            </span>
            <span>
              <strong>{model.relationships}</strong> relationships
            </span>
            <span>
              <strong>{model.findings}</strong>{" "}
              {model.findings === 1 ? "finding" : "findings"}
            </span>
          </div>
        </div>
        <p className="muted">
          Static observations and declared configuration. Runtime state is
          unknown.
        </p>
        {model.status !== "completed" && (
          <p className="notice">
            The system view is incomplete. {model.warnings.join(", ")}
          </p>
        )}
        <nav className="toolbar" aria-label="Architecture levels">
          {trail.map((item, index) => (
            <button
              key={item.id}
              disabled={index === trail.length - 1}
              onClick={() => navigate(trail.slice(0, index + 1))}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <h3>{model.parent.label}</h3>
        {current !== "system" && (
          <button onClick={() => investigateEntity(current)}>
            Investigate this component
          </button>
        )}
        {model.parent.graphId && (
          <button
            onClick={() => {
              if (model.parent.graphId) inspect(model.parent.graphId);
            }}
          >
            Inspect detailed entity
          </button>
        )}
        {model.locations.map((item) => (
          <p key={item}>
            <code>{item}</code>
          </p>
        ))}
        {!model.children.length && (
          <p className="muted">No child entities are recorded.</p>
        )}
        <ul className="entity-grid">
          {model.children.map((child) => (
            <li key={child.id}>
              <button
                className="system-entity"
                data-kind={child.kind}
                aria-label={child.label}
                onClick={() => navigate([...trail, child])}
              >
                <small>
                  <i aria-hidden="true" />
                  {child.kind.toLowerCase().replaceAll("_", " ")}
                </small>
                <strong>{child.label}</strong>
                <span aria-hidden="true">{child.expandable ? "›" : "↗"}</span>
              </button>
            </li>
          ))}
        </ul>
        {offset > 0 && (
          <button onClick={() => setOffset(Math.max(0, offset - 25))}>
            Previous entities
          </button>
        )}
        {model.next !== null && (
          <button onClick={() => setOffset(offset + 25)}>More entities</button>
        )}
      </section>
      <section className="panel">
        <AdvancedView key={scanId} api={api} prefix={prefix} />
        <h2>Relationships</h2>
        {relationships.isPending && <p role="status">Loading relationships…</p>}
        {relationships.isError && (
          <p role="alert">
            Relationships could not load. Retry this view.{" "}
            <button onClick={() => void relationships.refetch()}>
              Retry relationships
            </button>
          </p>
        )}
        <ul className="system-relationships">
          {relationships.data?.items.map((edge) => (
            <li key={edge.id}>
              <strong>{edge.from}</strong>
              <span aria-hidden="true">→</span>
              <strong>{edge.to}</strong>
              <small>
                {edge.kind.replaceAll("_", " ").toLowerCase()} ·{" "}
                {edge.certainty} · {edge.count}{" "}
                {edge.count === 1 ? "observation" : "observations"}
              </small>
              {edge.kind === "COMMUNICATES_WITH" && (
                <button onClick={() => investigateCommunication(edge.id)}>
                  Investigate communication
                </button>
              )}
            </li>
          ))}
        </ul>
        {relationships.data?.items.length === 0 && (
          <p className="muted">No relationships in this scope.</p>
        )}
        {edgeOffset > 0 && (
          <button onClick={() => setEdgeOffset(Math.max(0, edgeOffset - 25))}>
            Previous relationships
          </button>
        )}
        {typeof relationships.data?.next === "number" && (
          <button onClick={() => setEdgeOffset(edgeOffset + 25)}>
            More relationships
          </button>
        )}
      </section>
      {!!infrastructure.data?.files.length && (
        <section className="panel">
          <h2>Infrastructure observations</h2>
          <label>
            Infrastructure file
            <select
              value={file}
              onChange={(event) => setFile(event.target.value)}
            >
              <option value="">Choose a file</option>
              {infrastructure.data.files.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          {infrastructure.data.selection && (
            <p>Selected deployment · {infrastructure.data.selection}</p>
          )}
          {infrastructure.data.services.map((service) => (
            <div key={service.name} className="finding">
              <h3>{service.name}</h3>
              <code>{service.location}</code>
              {service.image && (
                <p>
                  Image <code>{service.image}</code>
                </p>
              )}
              {service.ports.map((port, index) => (
                <p key={index}>
                  Container {port.target}/{port.protocol}
                  {port.published !== undefined &&
                    ` · Host ${port.host ? port.host + ":" : ""}${port.published}`}
                </p>
              ))}
              {!!service.networks.length && (
                <p>Networks {service.networks.join(", ")}</p>
              )}
              {!!service.aliases.length && (
                <p>Aliases {service.aliases.join(", ")}</p>
              )}
              {infrastructure.data.bindings
                .filter(({ name }) => name === service.name)
                .map((binding) => (
                  <div key={binding.name}>
                    <p>
                      Application association · {binding.association}
                      {binding.module ? " · " + binding.module : ""}
                    </p>
                    <p>
                      Network context · {binding.mode}
                      {binding.networks.length
                        ? " · " + binding.networks.join(", ")
                        : ""}
                    </p>
                  </div>
                ))}
              {!!service.profiles.length && (
                <p>Profiles {service.profiles.join(", ")}</p>
              )}
              {!!service.environment.length && (
                <p>Environment names {service.environment.join(", ")}</p>
              )}
              {!!service.environmentFiles && (
                <p>Environment files declared: {service.environmentFiles}</p>
              )}
            </div>
          ))}
          {infrastructure.data.stages.map((stage) => (
            <div key={stage.location} className="finding">
              <h3>{stage.name}</h3>
              <code>{stage.location}</code>
              {stage.image && <p>Base {stage.image}</p>}
              {!!stage.exposed.length && (
                <p>Container ports {stage.exposed.join(", ")}</p>
              )}
              <p>
                {[
                  stage.entrypoint && "Entrypoint declared",
                  stage.command && "Command declared",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          ))}
        </section>
      )}
      {!!model.findings && (
        <section className="panel">
          <h2>System findings</h2>
          {findings.data?.items.map((item) => (
            <p key={item.id} className="system-advisory">
              <button
                aria-pressed={finding === item.id}
                onClick={() => setFinding(item.id)}
              >
                {item.title}
              </button>
              <span className="badge warning">{item.certainty}</span>
            </p>
          ))}
          {context.isFetching && (
            <p role="status">Loading supporting evidence…</p>
          )}
          {context.isError && (
            <p role="alert">
              Evidence could not load. Select the finding to retry or{" "}
              <button onClick={() => void context.refetch()}>
                Retry evidence
              </button>
            </p>
          )}
          {findingOffset > 0 && (
            <button
              onClick={() => setFindingOffset(Math.max(0, findingOffset - 25))}
            >
              Previous findings
            </button>
          )}
          {typeof findings.data?.next === "number" && (
            <button onClick={() => setFindingOffset(findingOffset + 25)}>
              More findings
            </button>
          )}
          {context.data && (
            <div className="finding">
              <h3>Investigation context</h3>
              <button onClick={() => investigateFinding(finding)}>
                Investigate and plan a correction
              </button>
              <p>{context.data.guidance}</p>
              {context.data.entities.map((item) => (
                <p key={item.id}>{item.label}</p>
              ))}
              {context.data.locations.map((item) => (
                <p key={item}>
                  <code>{item}</code>
                </p>
              ))}
              {context.data.related.map((item, index) => (
                <p key={index}>{item}</p>
              ))}
              {context.data.impact !== undefined && (
                <p>
                  Potential detailed-graph dependents shown ·{" "}
                  {context.data.impact.length}
                </p>
              )}
              <p className="muted">{context.data.limitations.join(" ")}</p>
            </div>
          )}
        </section>
      )}
    </>
  );
}

export function AdvancedView({
  api,
  prefix,
  initial,
}: {
  api: Api;
  prefix: string;
  initial?: string;
}) {
  const [kind, setKind] = useState(initial ?? "module"),
    [term, search] = useState(""),
    [offset, page] = useState(0),
    [open, toggle] = useState(!!initial);
  const result = useQuery({
    queryKey: [prefix, "advanced", kind, term, offset],
    enabled: open,
    retry: false,
    queryFn: () =>
      api(
        prefix +
          "/advanced?kind=" +
          kind +
          "&search=" +
          encodeURIComponent(term) +
          "&offset=" +
          offset,
        (v) => {
          const data = object(v);
          return {
            partial: boolean(data.partial),
            total: number(data.total),
            next: paging(data),
            items: list(data.items, object),
          };
        },
      ),
  });
  return (
    <details open={open} onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>Advanced architecture</summary>
      <p>
        Static evidence only. Review unresolved mappings before assuming a
        dependency. Isolated correction supports eligible Compose target ports
        only.
      </p>
      <label>
        Observation type
        <select
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
            page(0);
          }}
        >
          {Object.entries({
            module: "Module resolution",
            symbol: "Symbols and calls",
            endpoint: "API endpoints",
            client: "HTTP clients",
            database: "Database models and operations",
            configuration: "Configuration references",
            policy: "Policy decisions",
            metric: "Coupling and potential impact",
            adapter: "Adapter coverage",
          }).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Filter by module or observation
        <input
          type="search"
          maxLength={120}
          value={term}
          onChange={(e) => {
            search(e.target.value);
            page(0);
          }}
        />
      </label>
      {result.isError ? (
        <p role="alert">
          Unavailable for this scan. Check access or run a full scan.
        </p>
      ) : result.data ? (
        <>
          <p>
            {result.data.total} records ·{" "}
            {result.data.partial ? "Partial scan" : "Within scan limits"}
          </p>
          {result.data.total === 0 && (
            <p className="muted">
              No matching observations. Check another type or review adapter
              coverage.
            </p>
          )}
          <ul className="observations">
            {result.data.items.map((row, i) => (
              <li key={i}>
                <strong>{string(row.label)}</strong> {string(row.target)}
                <br />
                <code>{coordinates(row)}</code> · {string(row.state)} ·{" "}
                {string(row.reason)}
              </li>
            ))}
          </ul>
          {offset > 0 && (
            <button onClick={() => page(offset - 25)}>
              Previous observations
            </button>
          )}
          {result.data.next !== null && (
            <button onClick={() => page(offset + 25)}>More observations</button>
          )}
        </>
      ) : (
        <p>Loading observations…</p>
      )}
    </details>
  );
}
