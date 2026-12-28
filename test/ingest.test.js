import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ingestGoogleStatuses, recordObservations, ingestGoogleInto } from "../lib/ingest.js";

const FETCHED_AT = "2026-12-26T04:00:00.000Z";
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/google-flood-statuses.json", import.meta.url)),
);

// The store contract the ingestion module relies on: only `put`.
function fakeStore() {
  const byId = new Map();
  return {
    byId,
    async put(observation) {
      if (byId.has(observation.id)) return { inserted: false };
      byId.set(observation.id, observation);
      return { inserted: true };
    },
  };
}

test("each object entry becomes one observation; non-objects are dropped", () => {
  const observations = ingestGoogleStatuses(
    [{ severity: "SEVERITY_NORMAL" }, null, "junk", 42, { severity: "SEVERITY_ALERT" }],
    { district: "nowshera", fetchedAt: FETCHED_AT },
  );
  assert.equal(observations.length, 2);
  assert.equal(observations[1].risk, "high");
});

test("an absent or empty array yields no observations", () => {
  assert.deepEqual(ingestGoogleStatuses(undefined, { district: "nowshera", fetchedAt: FETCHED_AT }), []);
  assert.deepEqual(ingestGoogleStatuses([], { district: "nowshera", fetchedAt: FETCHED_AT }), []);
});

test("re-ingesting the same poll inserts nothing new", async () => {
  const store = fakeStore();
  const first = await ingestGoogleInto(store, fixture.floodStatuses, { district: "nowshera", fetchedAt: FETCHED_AT });
  assert.equal(first.inserted, 2);
  assert.equal(first.duplicate, 0);

  const second = await ingestGoogleInto(store, fixture.floodStatuses, {
    district: "nowshera",
    fetchedAt: "2026-12-26T05:00:00.000Z",
  });
  assert.equal(second.inserted, 0);
  assert.equal(second.duplicate, 2);
  assert.equal(store.byId.size, 2);
});

test("the fixture carries provenance and the worst risk is visible", () => {
  const observations = ingestGoogleStatuses(fixture.floodStatuses, { district: "nowshera", fetchedAt: FETCHED_AT });
  assert.equal(observations[0].source, "google-flood-forecasting");
  assert.equal(observations[0].stationId, "Kabul River at Nowshera");
  assert.equal(observations[0].issuedAt, "2026-12-26T03:00:00.000Z");
  assert.equal(observations[0].hasInundationMap, true);
  assert.equal(observations[0].fetchedAt, FETCHED_AT);
  assert.deepEqual(observations.map((o) => o.risk).sort(byCodeUnit), ["low", "medium"]);
});

test("recordObservations counts inserts against duplicates", async () => {
  const store = fakeStore();
  const observations = ingestGoogleStatuses(fixture.floodStatuses, { district: "nowshera", fetchedAt: FETCHED_AT });
  const counts = await recordObservations(store, observations);
  assert.deepEqual(counts, { inserted: 2, duplicate: 0, total: 2 });

  const again = await recordObservations(store, observations);
  assert.deepEqual(again, { inserted: 0, duplicate: 2, total: 2 });
});
