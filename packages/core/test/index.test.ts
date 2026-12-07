import { expect, test } from "vitest";
import { workspaceName } from "../src/index.js";

test("core exposes its canonical workspace name from its public entry point", () => {
  expect(workspaceName).toBe("@stacksentry/core");
});
