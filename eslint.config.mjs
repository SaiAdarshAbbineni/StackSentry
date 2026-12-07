import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "**/node_modules/",
    "**/.pnpm-store/",
    "**/{dist,build,out,coverage,.nyc_output,logs,tmp,temp}/",
    "**/*.{tsbuildinfo,log,tmp,temp}",
  ]),
  {
    files: [
      "{apps/cli,packages/core,packages/discovery,packages/static-analysis,packages/graph,packages/diagnostics}/{src,test}/**/*.ts",
    ],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
);
