import { test } from "node:test";
import assert from "node:assert/strict";

import { assess } from "../lib/assess.js";
import { UNAPPROVED_RULESET, riskForSeverity } from "../lib/ruleset.js";
import { severityToRisk } from "../lib/floodStatus.js";
import { createObservation, SOURCE } from "../lib/observation.js";

const NOW = Date.parse("2026-12-30T12:00:00.000Z");

function reading(overrides = {}) {
  return createObservation({
    district: "nowshera",
    source: SOURCE.GOOGLE,
    severity: "SEVERITY_NORMAL",
    issuedAt: new Date(NOW - 60_000).toISOString(),
    fetchedAt: new Date(NOW - 30_000).toISOString(),
    ...overrides,
  });
}

const staleTime = new Date(NOW - 7 * 60 * 60 * 1000).toISOString();

test("a fresh alert severity assesses to high", () => {
  const result = assess({ observations: [reading({ severity: "SEVERITY_ALERT" })], now: NOW });
  assert.equal(result.risk, "high");
  assert.equal(result.freshness, "fresh");
  assert.equal(result.severity, "SEVERITY_ALERT");
  assert.equal(result.rulesetVersion, UNAPPROVED_RULESET.version);
});

test("a stale reading is never reported as current", () => {
  const result = assess({
    observations: [reading({ severity: "SEVERITY_ALERT", issuedAt: staleTime })],
    now: NOW,
  });
  assert.equal(result.risk, null);
  assert.equal(result.freshness, "stale");
  // Severity is kept only as provenance, not as a current risk.
  assert.equal(result.severity, "SEVERITY_ALERT");
});

test("a stale severe reading does not mask a fresh clear one", () => {
  const result = assess({
    observations: [
      reading({ severity: "SEVERITY_ALERT", issuedAt: staleTime }),
      reading({ severity: "SEVERITY_NORMAL" }),
    ],
    now: NOW,
  });
  assert.equal(result.risk, "low");
  assert.equal(result.freshness, "fresh");
});

test("an unknown severity is never assessed as low", () => {
  const result = assess({ observations: [reading({ severity: "SOMETHING_NEW" })], now: NOW });
  assert.equal(result.risk, null);
  assert.equal(result.freshness, "fresh");
  assert.equal(result.severity, "SOMETHING_NEW");
});

test("no observations assesses to missing with no risk", () => {
  const result = assess({ observations: [], now: NOW });
  assert.equal(result.risk, null);
  assert.equal(result.freshness, "missing");
  assert.equal(result.severity, null);
});

test("assessment is a pure function: same input + ruleset = same output", () => {
  const observations = [reading({ severity: "SEVERITY_WARNING" })];
  const a = assess({ observations, now: NOW });
  const b = assess({ observations, now: NOW });
  assert.deepEqual(a, b);
});

test("a downgrade is held until seen on consecutive assessments", () => {
  const ruleset = { ...UNAPPROVED_RULESET, downgradeConsecutiveAssessments: 2 };
  const medium = [reading({ severity: "SEVERITY_WARNING" })];

  const first = assess({
    observations: medium,
    previousAssessment: { risk: "high", pendingDowngrade: null },
    now: NOW,
    ruleset,
  });
  assert.equal(first.risk, "high", "downgrade is held on the first sighting");
  assert.deepEqual(first.pendingDowngrade, { risk: "medium", count: 1 });

  const second = assess({
    observations: medium,
    previousAssessment: first,
    now: NOW,
    ruleset,
  });
  assert.equal(second.risk, "medium", "downgrade applies once the threshold is reached");
  assert.equal(second.pendingDowngrade, null);
});

test("a threshold of one applies the downgrade at once", () => {
  const ruleset = { ...UNAPPROVED_RULESET, downgradeConsecutiveAssessments: 1 };
  const result = assess({
    observations: [reading({ severity: "SEVERITY_NORMAL" })],
    previousAssessment: { risk: "high", pendingDowngrade: null },
    now: NOW,
    ruleset,
  });
  assert.equal(result.risk, "low");
  assert.equal(result.pendingDowngrade, null);
});

test("an upgrade applies immediately", () => {
  const result = assess({
    observations: [reading({ severity: "SEVERITY_ALERT" })],
    previousAssessment: { risk: "low", pendingDowngrade: null },
    now: NOW,
  });
  assert.equal(result.risk, "high");
  assert.equal(result.pendingDowngrade, null);
});

test("conflicting fresh sources are flagged and the worst wins", () => {
  const result = assess({
    observations: [
      reading({ severity: "SEVERITY_NORMAL", source: SOURCE.PDMA }),
      reading({ severity: "SEVERITY_ALERT", source: SOURCE.GOOGLE }),
    ],
    now: NOW,
  });
  assert.equal(result.risk, "high");
  assert.equal(result.conflict, true);
});

test("a single known risk is not a conflict", () => {
  const result = assess({ observations: [reading({ severity: "SEVERITY_WARNING" })], now: NOW });
  assert.equal(result.conflict, false);
});

test("an unknown reading does not override a known warning or count as conflict", () => {
  const result = assess({
    observations: [
      reading({ severity: "SOMETHING_NEW" }),
      reading({ severity: "SEVERITY_ALERT" }),
    ],
    now: NOW,
  });
  assert.equal(result.risk, "high");
  assert.equal(result.conflict, false);
});

test("the assessment reports the ruleset version it used", () => {
  const ruleset = { ...UNAPPROVED_RULESET, version: "test-9" };
  const result = assess({
    observations: [reading({ severity: "SEVERITY_NORMAL" })],
    now: NOW,
    ruleset,
  });
  assert.equal(result.rulesetVersion, "test-9");
});

test("the placeholder ruleset is explicitly unapproved and versioned", () => {
  assert.equal(UNAPPROVED_RULESET.approved, false);
  assert.equal(typeof UNAPPROVED_RULESET.version, "string");
  assert.ok(UNAPPROVED_RULESET.version.length > 0);
});

test("the ruleset's severity map cannot drift from the shipped severityToRisk", () => {
  for (const severity of Object.keys(UNAPPROVED_RULESET.severityToRisk)) {
    assert.equal(riskForSeverity(severity), severityToRisk(severity), severity);
  }
  assert.equal(riskForSeverity("SOMETHING_NEW"), null);
  assert.equal(riskForSeverity(undefined), null);
});
