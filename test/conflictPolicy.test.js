import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFLICT_POLICY, resolveConflict } from "../lib/conflictPolicy.js";

const NOW = Date.parse("2026-12-31T09:00:00.000Z");

function reading(overrides = {}) {
  return {
    district: "nowshera",
    source: "google-flood-forecasting",
    severity: "SEVERITY_NORMAL",
    risk: "low",
    issuedAt: "2026-12-31T08:30:00.000Z",
    fetchedAt: "2026-12-31T08:35:00.000Z",
    ...overrides,
  };
}

function google(risk, severity, extra = {}) {
  return reading({ source: "google-flood-forecasting", risk, severity, ...extra });
}

function pdma(risk, severity, extra = {}) {
  return reading({ source: "pdma", risk, severity, ...extra });
}

test("sources disagree: the most severe reading wins and is flagged (#184)", () => {
  const result = resolveConflict([google("low", "SEVERITY_NORMAL"), pdma("high", "SEVERE")], {
    now: NOW,
  });

  assert.equal(result.risk, "high");
  assert.equal(result.severity, "SEVERE");
  assert.equal(result.conflict, true);
  assert.equal(result.freshness, "fresh");
  assert.match(result.reason, /sources disagree/);
  assert.deepEqual(
    result.sources.map((s) => [s.source, s.risk]),
    [
      ["pdma", "high"],
      ["google-flood-forecasting", "low"],
    ],
  );
});

test("the safer warning is never overwritten by a milder source (#184)", () => {
  const orders = [
    [pdma("high", "SEVERE"), google("low", "SEVERITY_NORMAL")],
    [google("low", "SEVERITY_NORMAL"), pdma("high", "SEVERE")],
  ];
  for (const observations of orders) {
    assert.equal(resolveConflict(observations, { now: NOW }).risk, "high");
  }
});

test("agreeing sources are not reported as a conflict (#184)", () => {
  const result = resolveConflict([google("medium", "SEVERITY_WARNING"), pdma("medium", "WARNING")], {
    now: NOW,
  });

  assert.equal(result.risk, "medium");
  assert.equal(result.conflict, false);
  assert.match(result.reason, /sources agree/);
});

test("a stale severe reading is not a current risk and is not listed as a contributor (#184)", () => {
  const result = resolveConflict(
    [google("low", "SEVERITY_NORMAL"), pdma("high", "SEVERE", { issuedAt: "2026-12-30T00:00:00.000Z" })],
    { now: NOW },
  );

  assert.equal(result.freshness, "fresh");
  assert.equal(result.risk, "low");
  assert.equal(result.conflict, false);
  assert.deepEqual(
    result.sources.map((s) => s.source),
    ["google-flood-forecasting"],
  );

  const allStale = resolveConflict(
    [pdma("high", "SEVERE", { issuedAt: "2026-12-30T00:00:00.000Z" })],
    { now: NOW },
  );
  assert.equal(allStale.freshness, "stale");
  assert.equal(allStale.risk, null);
  assert.match(allStale.reason, /stale/);
});

test("unknown severity never becomes low, and never wins on rank (#184)", () => {
  const unknown = resolveConflict(
    [google(null, "SEVERITY_UNKNOWN"), pdma(null, null)],
    { now: NOW },
  );
  assert.equal(unknown.risk, null);
  assert.equal(unknown.conflict, false);
  assert.match(unknown.reason, /not assessed as low/);

  const mixed = resolveConflict([google(null, "SEVERITY_UNKNOWN"), pdma("medium", "WARNING")], {
    now: NOW,
  });
  assert.equal(mixed.risk, "medium");
  assert.equal(mixed.conflict, false);
});

test("malformed input yields no assessment instead of a crash (#184)", () => {
  for (const input of [undefined, null, "nope", [], [null, 42, "x"]]) {
    const result = resolveConflict(input, { now: NOW });
    assert.equal(result.risk, null);
    assert.equal(result.freshness, "missing");
    assert.deepEqual(result.sources, []);
  }
});

test("the same source reporting twice is one contributor, at its worst risk (#184)", () => {
  const result = resolveConflict(
    [
      google("low", "SEVERITY_NORMAL", { issuedAt: "2026-12-31T08:00:00.000Z" }),
      google("medium", "SEVERITY_WARNING", { issuedAt: "2026-12-31T08:10:00.000Z" }),
      pdma("medium", "WARNING"),
    ],
    { now: NOW },
  );

  assert.equal(result.sources.length, 2);
  assert.equal(result.risk, "medium");
  assert.equal(result.conflict, false);
});

test("the result is deterministic regardless of input order (#184)", () => {
  const a = google("low", "SEVERITY_NORMAL");
  const b = pdma("high", "SEVERE");
  const c = reading({ source: "field-report", risk: "medium", severity: "WARNING" });

  const forward = resolveConflict([a, b, c], { now: NOW });
  const reversed = resolveConflict([c, b, a], { now: NOW });
  assert.deepEqual(forward, reversed);
  assert.equal(forward.policyVersion, CONFLICT_POLICY.version);
  assert.equal(CONFLICT_POLICY.approved, false);
});

test("a policy override is honoured, including its reading age (#184)", () => {
  const strict = { ...CONFLICT_POLICY, maxReadingAgeMs: 60_000 };
  const result = resolveConflict([pdma("high", "SEVERE")], { now: NOW, policy: strict });

  assert.equal(result.freshness, "stale");
  assert.equal(result.risk, null);
  assert.equal(result.policyVersion, CONFLICT_POLICY.version);
});
