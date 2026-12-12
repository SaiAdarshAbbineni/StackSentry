// Labels are fixture expectations written independently of the scanner output.
export const targetPort = "compose-application-target-port-mismatch";
export const originMismatch = "deployment-origin-mismatch";
export const hostnameMismatch = "deployment-service-hostname-mismatch";
export const apiMismatch = "deployment-api-contract-mismatch";

export const evaluation = {
  [targetPort]: [
    [
      "literal-mismatch",
      "positive",
      { listen: "app.listen(8080);", ports: '["5000:8000"]' },
    ],
    ["constant-mismatch", "positive", { ports: '["5000:8000"]' }],
    [
      "long-target-mismatch",
      "positive",
      { ports: "[{target: 8000, published: 5000, host_ip: 127.0.0.1}]" },
    ],
    ["target-only-mismatch", "positive", { ports: "[8000]" }],
    ["normal-host-differs", "negative", {}],
    ["target-only-match", "negative", { ports: "[8080]" }],
    ["literal-match", "negative", { listen: "app.listen(8080);" }],
    ["host-matches-target-differs", "positive", { ports: '["8080:8000"]' }],
    [
      "two-listeners",
      "ambiguous",
      { listen: "app.listen(port); app.listen(8000);" },
    ],
    [
      "conditional-listener",
      "ambiguous",
      { listen: "if (enabled) app.listen(port);" },
    ],
    ["conflicting-bindings", "ambiguous", { duplicate: true }],
    [
      "environment-port",
      "unsupported",
      { listen: "app.listen(Number(process.env.PORT));" },
    ],
    ["unrelated-listen", "unsupported", { listen: "other.listen(9000);" }],
    ["unbound-entry", "unsupported", { unbound: true }],
    [
      "profile",
      "unsupported",
      { api: "    profiles: [extras]\n", ports: '["5000:8000"]' },
    ],
    [
      "host-networking",
      "unsupported",
      { api: "    network_mode: host\n", ports: '["5000:8000"]' },
    ],
    ["udp-target", "unsupported", { ports: '["5000:8000/udp"]' }],
    ["substituted-port", "unsupported", { ports: '["${PORT}:8000"]' }],
    ["compose-syntax-error", "unsupported", { malformed: true }],
    ["partial-inventory", "unsupported", { partial: true }],
    [
      "entrypoint-override",
      "unsupported",
      { api: "    entrypoint: [/bin/proxy]\n", ports: '["5000:8000"]' },
    ],
  ],
  [originMismatch]: [
    [
      "browser-published-port-differs",
      "positive",
      { origin: "http://127.0.0.1:5001" },
    ],
    ["browser-default-http-port", "positive", { origin: "http://localhost" }],
    [
      "container-loopback",
      "positive",
      { context: "container", origin: "http://localhost:8080" },
    ],
    [
      "container-published-port-used",
      "positive",
      { context: "container", origin: "http://api:5000" },
    ],
    [
      "container-alias-wrong-port",
      "positive",
      { context: "container", origin: "http://backend:9000" },
    ],
    ["browser-correct-binding", "negative", {}],
    ["browser-localhost", "negative", { origin: "http://localhost:5000" }],
    [
      "container-correct",
      "negative",
      { context: "container", origin: "http://api:8080" },
    ],
    [
      "container-correct-alias",
      "negative",
      { context: "container", origin: "http://backend:8080" },
    ],
    ["request-relative", "unsupported", { origin: "" }],
    ["local-https", "unsupported", { origin: "https://localhost:5010" }],
    [
      "external-browser-proxy",
      "unsupported",
      { origin: "http://edge.example.test:5010" },
    ],
    ["unpublished", "unsupported", { ports: "[8080]" }],
    [
      "second-published-binding",
      "ambiguous",
      { ports: '["5000:8080", "5001:8080"]' },
    ],
    ["uncontracted-client", "unsupported", { noCommunication: true }],
  ],
  [hostnameMismatch]: [
    [
      "missing-service-name",
      "positive",
      { context: "container", origin: "http://missing:8080" },
    ],
    [
      "missing-alias",
      "positive",
      { context: "container", origin: "http://back-end:8080" },
    ],
    [
      "shared-default-service",
      "negative",
      { context: "container", origin: "http://api:8080" },
    ],
    [
      "shared-default-alias",
      "negative",
      { context: "container", origin: "http://backend:8080" },
    ],
    [
      "shared-explicit-bridge",
      "negative",
      { context: "container", origin: "http://api:8080", custom: true },
    ],
    [
      "shared-explicit-bridge-missing",
      "positive",
      { context: "container", origin: "http://missing:8080", custom: true },
    ],
    [
      "case-insensitive-host",
      "negative",
      { context: "container", origin: "http://API:8080" },
    ],
    [
      "alias-collision",
      "ambiguous",
      {
        context: "container",
        origin: "http://backend:8080",
        aliasCollision: true,
      },
    ],
    [
      "different-networks",
      "unsupported",
      { context: "container", origin: "http://missing:8080", disjoint: true },
    ],
    [
      "external-network",
      "unsupported",
      { context: "container", origin: "http://missing:8080", external: true },
    ],
    [
      "custom-dns",
      "unsupported",
      {
        context: "container",
        origin: "http://missing:8080",
        web: "    dns: [192.0.2.1]\n",
      },
    ],
    [
      "extra-hosts",
      "unsupported",
      {
        context: "container",
        origin: "http://missing:8080",
        web: '    extra_hosts: ["missing:192.0.2.1"]\n',
      },
    ],
    [
      "external-fqdn",
      "unsupported",
      { context: "container", origin: "http://external.example.test:8080" },
    ],
    ["browser-short-name", "unsupported", { origin: "http://missing:5000" }],
    [
      "network-mode-service",
      "unsupported",
      {
        context: "container",
        origin: "http://missing:8080",
        web: "    network_mode: service:api\n",
      },
    ],
  ],
  [apiMismatch]: [
    ["method-differs", "positive", { requestMethod: "POST" }],
    ["path-differs", "positive", { path: "/missing" }],
    [
      "different-container-route",
      "positive",
      { context: "container", origin: "http://api:8080", path: "/missing" },
    ],
    ["direct-route-matches", "negative", {}],
    ["case-insensitive", "negative", { path: "/STATUS" }],
    ["trailing-slash", "negative", { path: "/status/" }],
    [
      "static-post",
      "negative",
      { requestMethod: "POST", route: 'app.post("/status", handler);' },
    ],
    [
      "router-mount",
      "unsupported",
      {
        requestMethod: "POST",
        route: 'const router = express.Router();\napp.use("/status", router);',
      },
    ],
    [
      "dynamic-route",
      "unsupported",
      { path: "/users/42", route: 'app.get("/users/:id", handler);' },
    ],
    [
      "wildcard-route",
      "unsupported",
      { path: "/missing", route: 'app.get("/*path", handler);' },
    ],
    [
      "dynamic-handler-registration",
      "unsupported",
      { route: "app.use(dynamic);", path: "/missing" },
    ],
    [
      "missing-closed-routes",
      "unsupported",
      { closed: false, path: "/missing" },
    ],
    ["implicit-head", "unsupported", { requestMethod: "HEAD" }],
    ["implicit-options", "unsupported", { requestMethod: "OPTIONS" }],
    ["partial-source", "unsupported", { partial: true, path: "/missing" }],
  ],
};
