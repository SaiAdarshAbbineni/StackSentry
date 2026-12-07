import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@stacksentry\/core$/,
        replacement: fileURLToPath(
          new URL("./packages/core/src/index.ts", import.meta.url),
        ),
      },
    ],
  },
  test: {
    environment: "node",
    include: ["{apps/cli,packages/core}/test/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["{apps/cli,packages/core}/src/**/*.ts"],
      exclude: [
        "**/*.d.ts",
        "**/{dist,build,out,coverage,node_modules,tmp,temp}/**",
      ],
      reporter: ["text", "html"],
    },
  },
});
