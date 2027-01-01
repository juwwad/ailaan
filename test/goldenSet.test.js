import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  GOLDEN_SET_FILE,
  buildObservations,
  checkGoldenCase,
  runGoldenSet,
  validateGoldenSet,
} from "../lib/goldenSet.js";
import { UNAPPROVED_RULESET } from "../lib/ruleset.js";

// Read through the exported path constant so a test failure also catches the
// constant drifting away from the file the eval harness will read.
const goldenSet = JSON.parse(
  readFileSync(fileURLToPath(new URL(`../${GOLDEN_SET_FILE}`, import.meta.url)), "utf8"),
);

function caseById(id) {
  return goldenSet.cases.find((caseSpec) => caseSpec.id === id);
}

test("the golden set is versioned and well formed", () => {
  const { ok, errors } = validateGoldenSet(goldenSet);
  assert.deepEqual(errors, []);
  assert.equal(ok, true);
  assert.match(goldenSet.version, /^golden-\d+\.\d+\.\d+$/);
  assert.ok(goldenSet.cases.length >= 6, "expected at least the six required input classes");
});

test("the golden set is pinned to the current ruleset version", () => {
  // A ruleset change must be a deliberate act: it has to come with a golden-set
  // version bump, not quietly re-interpret the same cases.
  assert.equal(goldenSet.rulesetVersion, UNAPPROVED_RULESET.version);
});

test("every golden case yields the assessment it expects", () => {
  const run = runGoldenSet(goldenSet);
  const failures = run.results
    .filter((result) => !result.ok)
    .map((result) => `${result.id}: ${JSON.stringify(result.mismatches)}`);
  assert.deepEqual(failures, []);
  assert.equal(run.failed, 0);
  assert.equal(run.passed, run.total);
  assert.equal(run.total, goldenSet.cases.length);
  assert.equal(run.version, goldenSet.version);
});

test("the golden set covers the required input classes", () => {
  const ids = new Set(goldenSet.cases.map((caseSpec) => caseSpec.id));
  for (const required of [
    "fresh-high",
    "stale",
    "missing",
    "conflict",
    "malformed",
    "unknown-severity",
  ]) {
    assert.ok(ids.has(required), `golden set is missing the ${required} case`);
  }
});

test("no golden case turns absent or out-of-date data into a risk", () => {
  for (const caseSpec of goldenSet.cases) {
    const actual = checkGoldenCase(caseSpec).actual;
    if (actual.freshness === "missing" || actual.freshness === "stale") {
      assert.equal(actual.risk, null, `${caseSpec.id} reported a risk from ${actual.freshness} data`);
    }
  }
});

test("a malformed payload is rejected rather than read as a clear signal", () => {
  const { observations, rejected } = buildObservations(caseById("malformed").observations);
  assert.equal(observations.length, 0);
  assert.equal(rejected, 4);
});

test("a wrong expectation is reported, not silently accepted", () => {
  const wrong = {
    ...caseById("fresh-high"),
    expect: { ...caseById("fresh-high").expect, risk: "low" },
  };
  const result = checkGoldenCase(wrong);
  assert.equal(result.ok, false);
  assert.deepEqual(result.mismatches, [
    { field: "risk", expected: "low", actual: "high" },
  ]);
});

test("an unversioned set is refused", () => {
  const { ok, errors } = validateGoldenSet({ cases: goldenSet.cases });
  assert.equal(ok, false);
  assert.ok(errors.includes("version is required"));
});

test("a case without a fixed evaluation time is refused", () => {
  const { ok, errors } = validateGoldenSet({
    version: "golden-1.0.0",
    cases: [{ id: "no-now", expect: { risk: null } }],
  });
  assert.equal(ok, false);
  assert.ok(errors.includes("cases[0] needs a valid now"));
  assert.throws(() => checkGoldenCase({ id: "no-now", expect: { risk: null } }), TypeError);
});

test("duplicate case ids are refused", () => {
  const { ok, errors } = validateGoldenSet({
    version: "golden-1.0.0",
    cases: [caseById("stale"), caseById("stale")],
  });
  assert.equal(ok, false);
  assert.ok(errors.includes("duplicate case id stale"));
});
