import { test } from "node:test";
import assert from "node:assert/strict";

import {
  HEALTH_OUTCOME,
  HEALTH_WINDOW_MS,
  createSourceHealthLog,
  lastSuccessFromObservations,
  normalizeHealthEvent,
  summarizeSourceHealth,
} from "../lib/sourceHealth.js";
import { createObservation, SOURCE } from "../lib/observation.js";
import { createMemoryStore } from "../lib/observationStore.js";

const NOW = Date.parse("2026-12-30T12:00:00.000Z");
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

function at(offsetMs) {
  return new Date(NOW - offsetMs).toISOString();
}

function summaryFor(events, options = {}) {
  return summarizeSourceHealth(events, { now: NOW, ...options });
}

function entryFor(summary, source) {
  return summary.sources.find((entry) => entry.source === source);
}

test("a healthy source reports its last success and no failures", () => {
  const summary = summaryFor([
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.SUCCESS, at: at(2 * HOUR) },
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.SUCCESS, at: at(5 * MINUTE) },
  ]);
  const google = entryFor(summary, SOURCE.GOOGLE);
  assert.equal(google.lastSuccessAt, at(5 * MINUTE));
  assert.equal(google.successCount, 2);
  assert.equal(google.failureCount, 0);
  assert.equal(google.failuresSinceLastSuccess, 0);
  assert.equal(google.degraded, false);
});

test("a failure after the last success degrades the source", () => {
  const summary = summaryFor([
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.SUCCESS, at: at(30 * MINUTE) },
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.FAILURE, at: at(10 * MINUTE) },
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.FAILURE, at: at(5 * MINUTE) },
  ]);
  const google = entryFor(summary, SOURCE.GOOGLE);
  assert.equal(google.lastSuccessAt, at(30 * MINUTE));
  assert.equal(google.lastFailureAt, at(5 * MINUTE));
  assert.equal(google.failuresSinceLastSuccess, 2);
  assert.equal(google.degraded, true);
});

test("a success after a failure recovers the source", () => {
  const summary = summaryFor([
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.FAILURE, at: at(20 * MINUTE) },
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.SUCCESS, at: at(5 * MINUTE) },
  ]);
  const google = entryFor(summary, SOURCE.GOOGLE);
  assert.equal(google.failureCount, 1);
  assert.equal(google.failuresSinceLastSuccess, 0);
  assert.equal(google.degraded, false);
});

test("a source we have heard nothing from is degraded, not healthy", () => {
  const summary = summaryFor([]);
  for (const source of [SOURCE.GOOGLE, SOURCE.PDMA]) {
    const entry = entryFor(summary, source);
    assert.equal(entry.lastSuccessAt, null);
    assert.equal(entry.successCount, 0);
    assert.equal(entry.degraded, true);
  }
});

test("fallbacks are counted per source over the window", () => {
  const summary = summaryFor([
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.FAILURE, at: at(20 * MINUTE) },
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.FALLBACK, at: at(19 * MINUTE) },
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.FALLBACK, at: at(9 * MINUTE) },
    { source: SOURCE.PDMA, outcome: HEALTH_OUTCOME.SUCCESS, at: at(9 * MINUTE) },
  ]);
  const google = entryFor(summary, SOURCE.GOOGLE);
  assert.equal(google.fallbackCount, 2);
  assert.equal(google.lastFallbackAt, at(9 * MINUTE));
  assert.equal(entryFor(summary, SOURCE.PDMA).fallbackCount, 0);
});

test("events outside the window are excluded from the counts", () => {
  const summary = summaryFor(
    [
      { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.FAILURE, at: at(30 * HOUR) },
      { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.SUCCESS, at: at(HOUR) },
    ],
    { windowMs: HEALTH_WINDOW_MS },
  );
  const google = entryFor(summary, SOURCE.GOOGLE);
  assert.equal(google.failureCount, 0);
  assert.equal(google.successCount, 1);
  assert.equal(google.degraded, false);
  assert.equal(summary.since, new Date(NOW - HEALTH_WINDOW_MS).toISOString());
});

test("a source that only failed outside the window counts as degraded", () => {
  const summary = summaryFor(
    [{ source: SOURCE.PDMA, outcome: HEALTH_OUTCOME.FAILURE, at: at(30 * HOUR) }],
    { windowMs: HEALTH_WINDOW_MS },
  );
  const pdma = entryFor(summary, SOURCE.PDMA);
  assert.equal(pdma.failureCount, 0);
  assert.equal(pdma.degraded, true);
});

test("each source is summarised separately", () => {
  const summary = summaryFor([
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.SUCCESS, at: at(5 * MINUTE) },
    { source: SOURCE.PDMA, outcome: HEALTH_OUTCOME.FAILURE, at: at(5 * MINUTE) },
  ]);
  assert.equal(entryFor(summary, SOURCE.GOOGLE).degraded, false);
  assert.equal(entryFor(summary, SOURCE.PDMA).degraded, true);
});

test("sources are listed in a stable order regardless of event order", () => {
  const forward = summaryFor([
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.SUCCESS, at: at(MINUTE) },
    { source: SOURCE.PDMA, outcome: HEALTH_OUTCOME.SUCCESS, at: at(MINUTE) },
  ]);
  const backward = summaryFor([
    { source: SOURCE.PDMA, outcome: HEALTH_OUTCOME.SUCCESS, at: at(MINUTE) },
    { source: SOURCE.GOOGLE, outcome: HEALTH_OUTCOME.SUCCESS, at: at(MINUTE) },
  ]);
  assert.deepEqual(
    forward.sources.map((entry) => entry.source),
    backward.sources.map((entry) => entry.source),
  );
  assert.deepEqual(
    forward.sources.map((entry) => entry.source),
    [SOURCE.GOOGLE, SOURCE.PDMA],
  );
});

test("an unknown source that reported is still summarised", () => {
  const summary = summaryFor([
    { source: "field-office", outcome: HEALTH_OUTCOME.SUCCESS, at: at(MINUTE) },
  ]);
  assert.equal(entryFor(summary, "field-office").successCount, 1);
});

test("a malformed health event is refused", () => {
  assert.throws(() => normalizeHealthEvent(null), TypeError);
  assert.throws(() => normalizeHealthEvent({ outcome: "success", at: at(0) }), TypeError);
  assert.throws(() => normalizeHealthEvent({ source: "x", outcome: "maybe", at: at(0) }), TypeError);
  assert.throws(() => normalizeHealthEvent({ source: "x", outcome: "success", at: "nope" }), TypeError);
});

test("a malformed event inside a summary is refused rather than skipped", () => {
  assert.throws(
    () => summaryFor([{ source: SOURCE.GOOGLE, outcome: "maybe", at: at(0) }]),
    TypeError,
  );
});

test("a non-positive window is refused", () => {
  assert.throws(() => summaryFor([], { windowMs: -1 }), TypeError);
  assert.throws(() => summaryFor([], { now: Number.NaN }), TypeError);
});

test("last success is derived from what the observation store holds", async () => {
  const store = createMemoryStore();
  const readings = [
    { severity: "SEVERITY_NORMAL", issuedAt: at(90 * MINUTE), fetchedAt: at(80 * MINUTE) },
    { severity: "SEVERITY_WARNING", issuedAt: at(20 * MINUTE), fetchedAt: at(10 * MINUTE) },
  ];
  for (const reading of readings) {
    await store.put(
      createObservation({
        district: "nowshera",
        source: SOURCE.GOOGLE,
        ...reading,
      }),
    );
  }

  const health = lastSuccessFromObservations(await store.list());
  const google = health.find((entry) => entry.source === SOURCE.GOOGLE);
  assert.equal(google.lastSuccessAt, at(10 * MINUTE));
  assert.equal(google.readings, 2);
  assert.equal(health.find((entry) => entry.source === SOURCE.PDMA).lastSuccessAt, null);
});

test("a store record with an unreadable fetch time is not counted as a success", () => {
  const health = lastSuccessFromObservations([
    { source: SOURCE.GOOGLE, fetchedAt: "not-a-time" },
    null,
    "google-flood-forecasting",
  ]);
  const google = health.find((entry) => entry.source === SOURCE.GOOGLE);
  assert.equal(google.lastSuccessAt, null);
  assert.equal(google.readings, 0);
});

test("the health log records and snapshots", () => {
  const log = createSourceHealthLog();
  log.recordSuccess(SOURCE.GOOGLE, at(20 * MINUTE));
  log.recordFailure(SOURCE.GOOGLE, at(10 * MINUTE));
  log.recordFallback(SOURCE.GOOGLE, at(9 * MINUTE));
  log.recordSuccess(SOURCE.PDMA, at(10 * MINUTE));

  const snapshot = log.snapshot({ now: NOW });
  const google = entryFor(snapshot, SOURCE.GOOGLE);
  assert.equal(google.successCount, 1);
  assert.equal(google.failureCount, 1);
  assert.equal(google.fallbackCount, 1);
  assert.equal(google.degraded, true);
  assert.equal(entryFor(snapshot, SOURCE.PDMA).degraded, false);
  assert.equal(log.events().length, 4);
});
