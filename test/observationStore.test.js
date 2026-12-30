import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createMemoryStore,
  createObservationStore,
  createPostgresStore,
} from "../lib/observationStore.js";

function observation(overrides = {}) {
  return {
    id: "id-nowshera-1",
    district: "nowshera",
    source: "google-flood-forecasting",
    stationId: "gauge-1",
    severity: "SEVERE",
    risk: "high",
    issuedAt: "2026-12-27T06:00:00.000Z",
    fetchedAt: "2026-12-27T06:05:00.000Z",
    forecastTrend: "rising",
    hasInundationMap: true,
    rawHash: "abc123",
    ...overrides,
  };
}

test("put inserts once and is idempotent by id (#180)", async () => {
  const store = createMemoryStore();

  const first = await store.put(observation());
  const again = await store.put(observation({ severity: "MINOR", risk: "low" }));

  assert.equal(first.inserted, true);
  assert.equal(again.inserted, false);
  // The first stored reading wins; a duplicate never rewrites history.
  assert.equal(again.observation.severity, "SEVERE");
  assert.equal((await store.list()).length, 1);
});

test("latestByDistrict returns the newest reading for that district only (#180)", async () => {
  const store = createMemoryStore();
  await store.put(
    observation({ id: "a", issuedAt: "2026-12-27T05:00:00.000Z" }),
  );
  await store.put(
    observation({ id: "b", issuedAt: "2026-12-27T07:00:00.000Z" }),
  );
  await store.put(
    observation({
      id: "c",
      district: "swat",
      issuedAt: "2026-12-27T08:00:00.000Z",
    }),
  );

  assert.equal((await store.latestByDistrict("nowshera")).id, "b");
  assert.equal((await store.latestByDistrict("swat")).id, "c");
  assert.equal(await store.latestByDistrict("mardan"), null);
});

test("list filters by district and since, newest first (#180)", async () => {
  const store = createMemoryStore();
  await store.put(observation({ id: "old", issuedAt: "2026-12-27T01:00:00.000Z" }));
  await store.put(observation({ id: "mid", issuedAt: "2026-12-27T03:00:00.000Z" }));
  await store.put(observation({ id: "new", issuedAt: "2026-12-27T05:00:00.000Z" }));
  await store.put(
    observation({ id: "swat", district: "swat", issuedAt: "2026-12-27T04:00:00.000Z" }),
  );

  const newestFirst = await store.list();
  assert.deepEqual(
    newestFirst.map((entry) => entry.id),
    ["new", "swat", "mid", "old"],
  );

  const nowshera = await store.list({ district: "nowshera" });
  assert.deepEqual(
    nowshera.map((entry) => entry.id),
    ["new", "mid", "old"],
  );

  const recent = await store.list({ since: "2026-12-27T03:00:00.000Z" });
  assert.deepEqual(
    recent.map((entry) => entry.id),
    ["new", "swat", "mid"],
  );
});

test("ordering is deterministic when timestamps collide (#180)", async () => {
  const store = createMemoryStore();
  const issuedAt = "2026-12-27T06:00:00.000Z";
  await store.put(observation({ id: "b", issuedAt }));
  await store.put(observation({ id: "a", issuedAt }));

  assert.deepEqual(
    (await store.list()).map((entry) => entry.id),
    ["a", "b"],
  );
});

test("a reading with no issue time orders by fetchedAt, never as fresh (#180)", async () => {
  const store = createMemoryStore();
  await store.put(
    observation({
      id: "no-issue",
      issuedAt: null,
      fetchedAt: "2026-12-27T09:00:00.000Z",
    }),
  );
  await store.put(observation({ id: "issued", issuedAt: "2026-12-27T07:00:00.000Z" }));

  const list = await store.list();
  assert.deepEqual(
    list.map((entry) => entry.id),
    ["no-issue", "issued"],
  );
});

test("list returns copies, so a caller cannot mutate stored readings (#180)", async () => {
  const store = createMemoryStore();
  await store.put(observation());

  const [returned] = await store.list();
  returned.district = "swat";

  assert.equal((await store.list())[0].district, "nowshera");
});

test("put rejects records the store cannot key or order (#180)", async () => {
  const store = createMemoryStore();

  await assert.rejects(() => store.put(null), /must be an object/);
  await assert.rejects(() => store.put({ district: "swat" }), /id is required/);
  await assert.rejects(
    () => store.put(observation({ id: "" })),
    /id is required/,
  );
  await assert.rejects(
    () => store.put(observation({ district: "" })),
    /district is required/,
  );
  await assert.rejects(
    () => store.put(observation({ fetchedAt: "not-a-time" })),
    /fetchedAt must be a valid time/,
  );
  await assert.rejects(
    () => store.put(observation({ issuedAt: "not-a-time" })),
    /issuedAt must be a valid time/,
  );
});

test("inherited id and district are rejected, not trusted (#180)", async () => {
  const store = createMemoryStore();
  const inherited = Object.create({
    id: "inherited-id",
    district: "swat",
    fetchedAt: "2026-12-27T06:05:00.000Z",
  });

  await assert.rejects(() => store.put(inherited), /id is required/);
});

test("the factory uses memory without DATABASE_URL (#180)", async () => {
  const store = createObservationStore({ env: {} });
  assert.equal((await store.put(observation())).inserted, true);
  assert.equal((await store.list()).length, 1);
});

test("the factory picks Postgres with DATABASE_URL, and it stays inert (#180)", async () => {
  const store = createObservationStore({
    env: { DATABASE_URL: "postgres://user:secret@example.invalid/db" },
  });

  // Construction connects to nothing; the first use names the missing piece
  // without echoing the connection string.
  await assert.rejects(
    () => store.put(observation()),
    (error) => {
      assert.match(error.message, /no query executor/);
      assert.doesNotMatch(error.message, /secret/);
      return true;
    },
  );
});

test("the Postgres store maps rows and counts inserted vs duplicate (#180)", async () => {
  const calls = [];
  const responses = [
    { rowCount: 1, rows: [] },
    { rowCount: 0, rows: [] },
    {
      rowCount: 1,
      rows: [
        {
          id: "row-1",
          district: "swat",
          source: "google-flood-forecasting",
          station_id: "gauge-9",
          severity: "SEVERE",
          risk: "high",
          issued_at: "2026-12-27T06:00:00.000Z",
          fetched_at: "2026-12-27T06:05:00.000Z",
          forecast_trend: "rising",
          has_inundation_map: true,
          raw_hash: "abc123",
        },
      ],
    },
    { rowCount: 1, rows: [] },
  ];
  const query = async (text, params) => {
    calls.push({ text, params });
    return responses.shift();
  };

  const store = createPostgresStore({ query });
  const observationRow = observation({ id: "row-1" });

  assert.equal((await store.put(observationRow)).inserted, true);
  assert.equal((await store.put(observationRow)).inserted, false);
  assert.match(calls[0].text, /ON CONFLICT \(id\) DO NOTHING/);
  assert.equal(calls[0].params[0], "row-1");

  const latest = await store.latestByDistrict("swat");
  assert.deepEqual(latest, {
    id: "row-1",
    district: "swat",
    source: "google-flood-forecasting",
    stationId: "gauge-9",
    severity: "SEVERE",
    risk: "high",
    issuedAt: "2026-12-27T06:00:00.000Z",
    fetchedAt: "2026-12-27T06:05:00.000Z",
    forecastTrend: "rising",
    hasInundationMap: true,
    rawHash: "abc123",
  });
  assert.deepEqual(calls[2].params, ["swat", null]);

  await store.list({ district: "nowshera", since: "2026-12-27T00:00:00.000Z" });
  assert.deepEqual(calls[3].params, ["nowshera", "2026-12-27T00:00:00.000Z"]);
});

test("a non-function query executor is rejected at construction (#180)", () => {
  assert.throws(() => createPostgresStore({ query: "not-a-function" }), /must be a function/);
});
