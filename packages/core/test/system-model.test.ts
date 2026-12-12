import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { ExtractionCache, scanRepository } from "../src/index.js";
import { parseCompose, parseDockerfile } from "../src/infrastructure.js";

test("Compose keeps scope, line positions, and host/target separation without retaining values", () => {
  const deployment = parseCompose(
    "compose.yaml",
    [
      "services:",
      "  api:",
      "    image: node:22",
      "    environment:",
      "      TOKEN: fixture-private-value",
      "    env_file: [.env]",
      "    healthcheck:",
      "      test: [CMD, /private-command]",
      "    build:",
      "      context: .",
      "      dockerfile: Dockerfile",
      "    ports:",
      '      - "127.0.0.1:8080:3000/udp"',
      "      - target: 3030",
      "        published: 8090",
      "    networks: [app]",
      "networks:",
      "  app: {}",
    ].join("\n"),
  );
  expect(deployment?.complete).toBe(true);
  expect(deployment?.services[0]).toMatchObject({
    name: "api",
    position: { file: "compose.yaml", line: 2, column: 3 },
    environment: ["TOKEN"],
    environmentFiles: 1,
    healthcheck: true,
    networks: ["app"],
    build: { local: true, dockerfile: "Dockerfile" },
    ports: [
      { target: 3000, published: 8080, host: "127.0.0.1", protocol: "udp" },
      { target: 3030, published: 8090, protocol: "tcp" },
    ],
  });
  expect(JSON.stringify(deployment)).not.toMatch(
    /fixture-private-value|private-command|\.env/u,
  );
});

test.each([
  "services: &a { api: { image: node } }\nother: *a",
  "services: !custom { api: {} }",
  "services: {}\n---\nservices: {}",
  "services:\n  api: {}\n  api: {}",
  "services: {a: " + "[".repeat(180) + "0" + "]".repeat(180) + "}",
])("rejects unsupported or unbounded YAML constructs", (input) => {
  expect(parseCompose("compose.yaml", input)).toBeUndefined();
});

test("dynamic bindings and unsafe build contexts remain unresolved", () => {
  const deployment = parseCompose(
    "compose.yaml",
    'services:\n  api:\n    ports: ["${PORT}:3000"]\n    build: ../private\n',
  );
  expect(deployment).toMatchObject({
    complete: false,
    services: [{ ports: [], build: { local: false } }],
  });
});

test("Docker observes stage links and port declarations without command arguments", () => {
  const stages = parseDockerfile(
    "Dockerfile",
    [
      "FROM node:22 AS build",
      "WORKDIR /app",
      "ARG BUILD_TOKEN=fixture-private-value",
      "FROM build AS production",
      "COPY --from=build /app/out /opt/service",
      "EXPOSE 3000/tcp",
      'ENTRYPOINT ["private-entry"]',
      'CMD ["private-command"]',
    ].join("\n"),
  );
  expect(stages).toMatchObject([
    { name: "build", workdirs: ["/app"], variableNames: ["BUILD_TOKEN"] },
    {
      name: "production",
      copies: [{ from: "build", sources: 1 }],
      exposed: [{ port: 3000, protocol: "tcp" }],
      entrypoint: true,
      command: true,
    },
  ]);
  expect(JSON.stringify(stages)).not.toMatch(
    /fixture-private-value|private-entry|private-command/u,
  );
});

test("pipeline preserves the graph, aggregates workspace relationships, and recomputes changed infrastructure on a warm scan", async () => {
  const root = await mkdtemp(
    join(await realpath(tmpdir()), "stacksentry-system-"),
  );
  try {
    await Promise.all(
      ["apps/api", "packages/shared"].map((path) =>
        mkdir(join(root, path), { recursive: true }),
      ),
    );
    const put = (file: string, text: string) =>
      writeFile(join(root, file), text);
    await Promise.all([
      put(
        "package.json",
        '{"name":"workspace","workspaces":["apps/*","packages/*"]}',
      ),
      put(
        "apps/api/package.json",
        '{"name":"api","dependencies":{"express":"^5","shared":"*"}}',
      ),
      put("packages/shared/package.json", '{"name":"shared"}'),
      put("packages/shared/index.ts", "export const value=1;"),
      put("client.ts", 'fetch("http://127.0.0.1:3000/fixture");'),
      put(
        "unmatched.ts",
        'fetch("http://127.0.0.1:3000/unmatched");\nfetch("https://127.0.0.1:3000/fixture");',
      ),
      put(
        "apps/api/main.ts",
        'import express from "express";\nimport {value} from "shared";\nconst app=express();\napp.get("/fixture", () => value);\napp.listen(3000,"127.0.0.1");\nexport const usesConfigured = process.env.CONFIGURED;\nexport const usesMissing = process.env.MISSING;\nexport const usesMissingAgain = process.env["MISSING"];',
      ),
      put(
        "vite.config.ts",
        'import {defineConfig} from "vite";\nexport default defineConfig({server:{proxy:{"/fixture":{target:"http://127.0.0.1:3000"}}}});',
      ),
      put("Dockerfile", "FROM node:22\nEXPOSE 3000"),
      put(
        "stacksentry.config.json",
        '{"enabled":true,"forbiddenPackageDependencies":[{"from":"api","to":"shared"}],"environmentContracts":[{"module":"apps/api/main.ts","variables":["CONFIGURED"]}]}',
      ),
      put(
        "compose.yaml",
        'services:\n  api:\n    build: .\n    ports: ["8080:3000"]\n    depends_on: [absent]\n  proxy:\n    ports: ["8080:9000"]\n',
      ),
    ]);
    const extractionCache = new ExtractionCache();
    const first = await scanRepository(root, { extractionCache });
    expect(first.graph?.nodes.some(({ kind }) => kind === "MODULE")).toBe(true);
    expect(first.system?.entities.map(({ kind }) => kind)).toEqual(
      expect.arrayContaining([
        "APPLICATION",
        "PACKAGE",
        "SERVICE",
        "CONTAINER_STAGE",
      ]),
    );
    expect(
      first.staticAnalysis?.modules.some((module) =>
        module.configuration.some(({ kind }) => kind === "vite-proxy"),
      ),
    ).toBe(true);
    expect(first.system?.findings.map(({ ruleId }) => ruleId).sort()).toEqual([
      "compose-published-port-overlap",
      "compose-undefined-service",
      "configuration-contract-missing-variable",
      "policy-forbidden-package-dependency",
    ]);
    expect(
      first.system?.findings.find(
        ({ ruleId }) => ruleId === "configuration-contract-missing-variable",
      )?.evidence,
    ).toHaveLength(2);
    const communication = first.system?.relationships.filter(
      ({ kind }) => kind === "COMMUNICATES_WITH",
    );
    expect(communication).toHaveLength(1);
    expect(communication?.[0]).toMatchObject({
      certainty: "potential",
      count: 1,
    });
    expect(communication?.[0]?.evidence).toHaveLength(3);
    const fixed =
      'services:\n  api:\n    build: .\n    ports: ["8080:3000"]\n    depends_on: [proxy]\n  proxy:\n    ports: ["8080:9000/udp"]\n';
    await put("compose.yaml", fixed);
    await put(
      "stacksentry.config.json",
      '{"enabled":true,"forbiddenPackageDependencies":[{"from":"api","to":"shared"}],"environmentContracts":[{"module":"apps/api/main.ts","variables":["CONFIGURED","MISSING"]}]}',
    );
    const increment = await scanRepository(root, { extractionCache });
    const full = await scanRepository(root);
    const semantic = (report: typeof full) =>
      report.system && {
        entities: report.system.entities,
        relationships: report.system.relationships,
        findings: report.system.findings,
        warnings: report.system.warnings,
      };
    expect(increment.staticAnalysis?.incremental?.reused).toBeGreaterThan(0);
    expect(semantic(increment)).toEqual(semantic(full));
    expect(increment.system?.findings.map(({ ruleId }) => ruleId)).toEqual([
      "policy-forbidden-package-dependency",
    ]);
    const partial = await scanRepository(root, { maxFiles: 0 });
    expect(partial.system).toMatchObject({ status: "partial", findings: [] });
    await put(
      "stacksentry.config.json",
      '{"enabled":true,"environmentContracts":[{"module":"../private.ts","variables":[]}]}',
    );
    expect(
      (await scanRepository(root, { extractionCache })).system,
    ).toMatchObject({
      status: "partial",
      warnings: ["POLICY_UNSUPPORTED"],
      findings: [],
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
