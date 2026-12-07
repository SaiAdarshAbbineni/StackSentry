import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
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
    include: [
      "{apps/cli,packages/core,packages/discovery,packages/static-analysis,packages/graph,packages/diagnostics}/test/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      include: [
        "{apps/cli,packages/core,packages/discovery,packages/static-analysis,packages/graph,packages/diagnostics}/src/**/*.ts",
      ],
      exclude: [
        "**/*.d.ts",
        "**/{dist,build,out,coverage,node_modules,tmp,temp}/**",
      ],
      reporter: ["text", "html"],
    },
  },
});
