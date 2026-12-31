import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ingestPdmaInto, parseIssuedAt, parsePdmaAdvisory } from "../lib/ingestPdma.js";

const FETCHED_AT = "2026-12-26T05:00:00.000Z";
const fixture = readFileSync(
  new URL("./fixtures/pdma-advisory-placeholder.txt", import.meta.url),
  "utf8",
);

// Collects log lines instead of writing to the console, so a test can assert
// that a dropped bulletin leaves an operator-visible reason.
function collectLogs() {
  const lines = [];
  return { lines, log: (line) => lines.push(line) };
}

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

test("the fixture's district lines become observations with derived risk", () => {
  const { observations } = parsePdmaAdvisory(fixture, { fetchedAt: FETCHED_AT, log: () => {} });
  assert.deepEqual(
    observations.map((o) => [o.district, o.severity, o.risk]),
    [
      ["nowshera", "SEVERITY_ALERT", "high"],
      ["charsadda", "SEVERITY_WARNING", "medium"],
      ["peshawar", "SEVERITY_NORMAL", "low"],
    ],
  );
});

test("provenance and freshness are recorded on every observation", () => {
  const { observations } = parsePdmaAdvisory(fixture, { fetchedAt: FETCHED_AT, log: () => {} });
  for (const observation of observations) {
    assert.equal(observation.source, "pdma");
    assert.equal(observation.fetchedAt, FETCHED_AT);
    assert.equal(observation.issuedAt, "2026-12-26T04:30:00.000Z");
    assert.equal(observation.stationId, null);
    assert.match(observation.rawHash, /^[0-9a-f]{64}$/);
  }
});

test("an unknown level is dropped, never treated as low", () => {
  const { observations, dropped } = parsePdmaAdvisory(fixture, {
    fetchedAt: FETCHED_AT,
    log: () => {},
  });
  assert.equal(observations.some((o) => o.district === "mardan"), false);
  assert.equal(dropped.filter((d) => d.reason === "unknown-level").length, 1);
});

test("a line naming more than one district is dropped, not split", () => {
  const { observations, dropped } = parsePdmaAdvisory(fixture, {
    fetchedAt: FETCHED_AT,
    log: () => {},
  });
  assert.equal(dropped.some((d) => d.reason === "multiple-districts"), true);
  assert.equal(observations.length, 3);
});

test("unparseable input yields zero observations and a logged reason", () => {
  for (const text of ["", "   ", null, 42, "No district is named here."]) {
    const { lines, log } = collectLogs();
    const { observations, dropped } = parsePdmaAdvisory(text, { fetchedAt: FETCHED_AT, log });
    assert.deepEqual(observations, []);
    assert.equal(dropped.length, 1);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /reason=(empty-text|issued-time-missing)/);
  }
});

test("every distinct drop reason is logged exactly once", () => {
  const { lines, log } = collectLogs();
  parsePdmaAdvisory(fixture, { fetchedAt: FETCHED_AT, log });
  const reasons = lines.map((line) => line.replace(/^.*reason=/, ""));
  assert.deepEqual([...reasons].sort(), [...new Set(reasons)].sort());
  assert.deepEqual(new Set(reasons), new Set(["unknown-level", "multiple-districts"]));
});

test("a time without a stated offset stays unknown instead of assumed local", () => {
  const { observations, dropped } = parsePdmaAdvisory("Swat — Level 2\n2026-12-26 09:30", {
    fetchedAt: FETCHED_AT,
    log: () => {},
  });
  assert.equal(observations.length, 1);
  assert.equal(observations[0].issuedAt, null);
  assert.equal(observations[0].risk, "medium");
  assert.equal(dropped.some((d) => d.reason === "issued-time-without-offset"), true);
});

test("parseIssuedAt reads an explicit offset or PKT and rejects the rest", () => {
  assert.deepEqual(parseIssuedAt("Issued 2026-12-26T09:30Z"), {
    issuedAt: "2026-12-26T09:30:00Z",
    reason: null,
  });
  assert.deepEqual(parseIssuedAt("Issued 2026-12-26 09:30:15 +0500"), {
    issuedAt: "2026-12-26T09:30:15+05:00",
    reason: null,
  });
  assert.deepEqual(parseIssuedAt("Issued 2026-12-26 09:30 PKT"), {
    issuedAt: "2026-12-26T09:30:00+05:00",
    reason: null,
  });
  assert.deepEqual(parseIssuedAt("Issued 26 December 2026"), {
    issuedAt: null,
    reason: "issued-time-missing",
  });
});

test("conflicting level labels on one line are dropped", () => {
  const { observations, dropped } = parsePdmaAdvisory("Nowshera — Level 3, Severity: low", {
    fetchedAt: FETCHED_AT,
    log: () => {},
  });
  assert.deepEqual(observations, []);
  assert.equal(dropped[0].reason, "conflicting-level");
});

test("parsing the same bulletin twice produces the same ids, so dedupe holds", async () => {
  const first = parsePdmaAdvisory(fixture, { fetchedAt: FETCHED_AT, log: () => {} });
  const second = parsePdmaAdvisory(fixture, { fetchedAt: "2026-12-26T06:00:00.000Z", log: () => {} });
  assert.deepEqual(
    second.observations.map((o) => o.id),
    first.observations.map((o) => o.id),
  );

  const store = fakeStore();
  const once = await ingestPdmaInto(store, fixture, { fetchedAt: FETCHED_AT, log: () => {} });
  const again = await ingestPdmaInto(store, fixture, { fetchedAt: FETCHED_AT, log: () => {} });
  assert.equal(once.inserted, 3);
  assert.equal(again.inserted, 0);
  assert.equal(again.duplicate, 3);
  assert.equal(store.byId.size, 3);
});

test("a changed bulletin hashes differently, so it is stored as new", () => {
  const before = parsePdmaAdvisory("Nowshera — Level 1", { fetchedAt: FETCHED_AT, log: () => {} });
  const after = parsePdmaAdvisory("Nowshera — Level 3", { fetchedAt: FETCHED_AT, log: () => {} });
  assert.notEqual(before.observations[0].id, after.observations[0].id);
});

test("parsing is a pure function of the text and the fetch time", () => {
  const run = () => parsePdmaAdvisory(fixture, { fetchedAt: FETCHED_AT, log: () => {} });
  assert.deepEqual(run(), run());
  assert.throws(() => parsePdmaAdvisory(fixture, { log: () => {} }), /fetchedAt is required/);
});
