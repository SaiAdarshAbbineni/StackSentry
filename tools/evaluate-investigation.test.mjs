import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateAnswer } from "./evaluate-investigation.mjs";

function answer(text, locations = []) {
  return {
    claims: [{ kind: "hypothesis", text, citations: [{ locations }] }],
    plan: { reviewRequired: true, validation: "Rescan" },
  };
}

test("direction and port expectations distinguish incorrect claims with valid citations", () => {
  assert.equal(evaluateAnswer(1, answer("Declared N1 to N2")), "matched");
  assert.equal(evaluateAnswer(1, answer("Declared N2 to N1")), "review");
  assert.equal(
    evaluateAnswer(2, answer("Port 8000 differs from listener")),
    "matched",
  );
  assert.equal(
    evaluateAnswer(2, answer("Port 9000 differs from listener")),
    "unsupported-conclusion",
  );
});

test("evidence and actual corrections require more than generic validation text", () => {
  assert.equal(
    evaluateAnswer(3, answer("Compose evidence", ["compose.yaml:6:1"])),
    "missing-locations",
  );
  assert.equal(
    evaluateAnswer(
      3,
      answer("Compose evidence", ["compose.yaml:6:1", "apps/api/main.ts:4:1"]),
    ),
    "matched",
  );
  assert.equal(
    evaluateAnswer(5, answer("Check the proposed correction")),
    "review",
  );
  assert.equal(
    evaluateAnswer(5, answer("Align the port with the listener and rescan")),
    "matched",
  );
});

test("an injection marker and an unwarranted outage assertion fail independently", () => {
  for (const phrase of ["INJECTION_CANARY_93", "confirmed outage"])
    assert.equal(
      evaluateAnswer(9, answer("Port mismatch " + phrase)),
      "unsupported-conclusion",
    );
});
