import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SOURCE,
  createObservation,
  fromGoogleStatus,
  fromNormalizedStatus,
  hashPayload,
  observationId,
  validateObservation,
} from "../lib/observation.js";

const FETCHED_AT = "2026-12-26T04:00:00.000Z";

test("createObservation fails without district, source or fetchedAt", () => {
  assert.throws(() => createObservation({ source: SOURCE.GOOGLE, fetchedAt: FETCHED_AT }), /district/);
  assert.throws(() => createObservation({ district: "nowshera", fetchedAt: FETCHED_AT }), /source/);
  assert.throws(() => createObservation({ district: "nowshera", source: SOURCE.GOOGLE }), /fetchedAt/);
});

test("an unrecognised severity never becomes low", () => {
  const observation = fromGoogleStatus(
    { severity: "SOMETHING_NEW", gaugeLocation: "X", issuedTime: FETCHED_AT },
    { district: "nowshera", fetchedAt: FETCHED_AT },
  );
  assert.equal(observation.risk, null);
  assert.equal(observation.severity, "SOMETHING_NEW");
});

test("a known severity maps to its risk", () => {
  const observation = fromGoogleStatus(
    { severity: "SEVERITY_ALERT", gaugeLocation: "X", issuedTime: FETCHED_AT },
    { district: "nowshera", fetchedAt: FETCHED_AT },
  );
  assert.equal(observation.risk, "high");
  assert.equal(observation.source, SOURCE.GOOGLE);
});

test("an explicit null risk is preserved instead of being re-derived", () => {
  const observation = createObservation({
    district: "nowshera",
    source: SOURCE.PDMA,
    severity: "SEVERITY_WARNING",
    risk: null,
    fetchedAt: FETCHED_AT,
  });
  assert.equal(observation.risk, null);
});

test("issuedAt and fetchedAt are normalised to ISO strings", () => {
  const observation = createObservation({
    district: "nowshera",
    source: SOURCE.GOOGLE,
    fetchedAt: new Date("2026-12-26T04:00:00.000Z"),
    issuedAt: "2026-12-26T03:00:00.000Z",
  });
  assert.equal(observation.fetchedAt, FETCHED_AT);
  assert.equal(observation.issuedAt, "2026-12-26T03:00:00.000Z");
});

test("an invalid fetchedAt throws", () => {
  assert.throws(
    () => createObservation({ district: "nowshera", source: SOURCE.GOOGLE, fetchedAt: "not-a-date" }),
    /fetchedAt/,
  );
});

test("the same reading gets a stable id; a new issue time gets a new id", () => {
  const entry = { severity: "SEVERITY_WARNING", gaugeLocation: "X", issuedTime: "2026-12-26T03:00:00.000Z" };
  const a = fromGoogleStatus(entry, { district: "nowshera", fetchedAt: FETCHED_AT });
  const b = fromGoogleStatus(entry, { district: "nowshera", fetchedAt: "2026-12-26T05:00:00.000Z" });
  assert.equal(a.id, b.id);

  const later = fromGoogleStatus(
    { ...entry, issuedTime: "2026-12-26T03:30:00.000Z" },
    { district: "nowshera", fetchedAt: FETCHED_AT },
  );
  assert.notEqual(a.id, later.id);
});

test("hashPayload ignores object key order but not array order", () => {
  assert.equal(hashPayload({ a: 1, b: 2 }), hashPayload({ b: 2, a: 1 }));
  assert.notEqual(hashPayload([1, 2]), hashPayload([2, 1]));
});

test("observationId changes with source and district", () => {
  const base = { stationId: "X", issuedAt: FETCHED_AT, rawHash: "h" };
  assert.notEqual(
    observationId({ ...base, source: SOURCE.GOOGLE, district: "nowshera" }),
    observationId({ ...base, source: SOURCE.PDMA, district: "nowshera" }),
  );
  assert.notEqual(
    observationId({ ...base, source: SOURCE.GOOGLE, district: "nowshera" }),
    observationId({ ...base, source: SOURCE.GOOGLE, district: "swat" }),
  );
});

test("validateObservation ignores fields inherited from the prototype", () => {
  const inherited = Object.create({ district: "nowshera", source: SOURCE.GOOGLE });
  inherited.fetchedAt = FETCHED_AT;
  inherited.risk = null;
  const result = validateObservation(inherited);
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes("district is required"));
  assert.ok(result.errors.includes("source is required"));
});

test("fromNormalizedStatus keeps an unknown risk null", () => {
  const observation = fromNormalizedStatus(
    { risk: null, severity: "SEVERITY_UNKNOWN", gaugeLocation: "X", issuedTime: FETCHED_AT, source: SOURCE.GOOGLE },
    { district: "nowshera", fetchedAt: FETCHED_AT },
  );
  assert.equal(observation.risk, null);
  assert.equal(observation.stationId, "X");
});
