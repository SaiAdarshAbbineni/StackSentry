import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@stacksentry/runtime-intelligence",
        replacement: fileURLToPath(
          new URL(
            "./packages/runtime-intelligence/src/index.ts",
            import.meta.url,
          ),
        ),
      },
      {
        find: /^@stacksentry\/investigation$/,
        replacement: fileURLToPath(
          new URL("./packages/investigation/src/index.ts", import.meta.url),
        ),
      },
      {
        find: /^@stacksentry\/jobs$/,
        replacement: fileURLToPath(
          new URL("./packages/jobs/src/index.ts", import.meta.url),
        ),
      },
      {
        find: /^@stacksentry\/storage$/,
        replacement: fileURLToPath(
          new URL("./packages/storage/src/index.ts", import.meta.url),
        ),
      },
      {
        find: /^@stacksentry\/diagnostics$/,
        replacement: fileURLToPath(
          new URL("./packages/diagnostics/src/index.ts", import.meta.url),
        ),
      },
      {
        find: /^@stacksentry\/graph$/,
        replacement: fileURLToPath(
          new URL("./packages/graph/src/index.ts", import.meta.url),
        ),
      },
      {
        find: /^@stacksentry\/static-analysis$/,
        replacement: fileURLToPath(
          new URL("./packages/static-analysis/src/index.ts", import.meta.url),
        ),
      },
      {
        find: /^@stacksentry\/core$/,
        replacement: fileURLToPath(
          new URL("./packages/core/src/index.ts", import.meta.url),
        ),
      },
      {
        find: /^@stacksentry\/discovery$/,
        replacement: fileURLToPath(
          new URL("./packages/discovery/src/index.ts", import.meta.url),
        ),
      },
    ],
  },
  test: {
    environment: "node",
    // Filesystem fixtures and child processes compete for I/O on busy runners.
    maxWorkers: 4,
    include: [
      "{apps/cli,apps/server,apps/dashboard,packages/core,packages/discovery,packages/static-analysis,packages/graph,packages/diagnostics,packages/storage,packages/jobs,packages/investigation,packages/runtime-intelligence}/test/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      include: [
        "{apps/cli,apps/server,apps/dashboard,packages/core,packages/discovery,packages/static-analysis,packages/graph,packages/diagnostics,packages/storage,packages/jobs,packages/investigation,packages/runtime-intelligence}/src/**/*.{ts,tsx}",
      ],
      exclude: [
        "**/*.d.ts",
        "**/{dist,build,out,coverage,node_modules,tmp,temp}/**",
      ],
      reporter: ["text", "html"],
    },
  },
});
