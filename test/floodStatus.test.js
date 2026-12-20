import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeFloodStatuses,
  severityToRisk,
  simulatedStatus,
  fetchLiveFloodStatus,
} from "../lib/floodStatus.js";
import {
  isValidDistrict,
  boundingBox,
  DISTRICT_KEYS,
} from "../lib/districts.js";
import { runInFreshProcess } from "../test-helpers/runInFreshProcess.js";

test("severityToRisk maps known severities and refuses to guess", () => {
  assert.equal(severityToRisk("NO_FLOODING"), "low");
  assert.equal(severityToRisk("SEVERITY_ALERT"), "high");
  assert.equal(severityToRisk("SEVERITY_WARNING"), "medium");
  assert.equal(severityToRisk("SEVERITY_NORMAL"), "low");
  // Unknown or unrecognised must never read as a safe "low" (issue #31).
  assert.equal(severityToRisk("SEVERITY_UNKNOWN"), null);
  assert.equal(severityToRisk("SOMETHING_ELSE"), null);
  assert.equal(severityToRisk(undefined), null);
});

test("normalizeFloodStatuses maps the first Google status", () => {
  const out = normalizeFloodStatuses([
    {
      severity: "SEVERITY_ALERT",
      gaugeLocation: "Kabul River at Nowshera",
      issuedTime: "2026-01-01T00:00:00Z",
      forecastTrend: "RISING",
      inundationMapSet: ["map-1"],
    },
  ]);
  assert.equal(out.risk, "high");
  assert.equal(out.severity, "SEVERITY_ALERT");
  assert.equal(out.gaugeLocation, "Kabul River at Nowshera");
  assert.equal(out.hasInundationMap, true);
  assert.equal(out.source, "google-flood-forecasting");
});

test("normalizeFloodStatuses returns null for empty/missing statuses", () => {
  assert.equal(normalizeFloodStatuses([]), null);
  assert.equal(normalizeFloodStatuses(undefined), null);
  assert.equal(normalizeFloodStatuses(null), null);
});

test("normalizeFloodStatuses carries an unknown severity through as risk null", () => {
  const out = normalizeFloodStatuses([{ severity: "SEVERITY_UNKNOWN" }]);
  assert.equal(out.risk, null);
  assert.equal(out.severity, "SEVERITY_UNKNOWN");
  assert.equal(out.source, "google-flood-forecasting");
});

test("normalizeFloodStatuses reports the most severe status, not the first", () => {
  // A district's bounding box can cover several gauges; a clear reading must not
  // mask a worse one later in the array.
  const out = normalizeFloodStatuses([
    { severity: "SEVERITY_NORMAL", gaugeLocation: "clear gauge" },
    { severity: "SEVERITY_ALERT", gaugeLocation: "alert gauge" },
  ]);
  assert.equal(out.risk, "high");
  assert.equal(out.severity, "SEVERITY_ALERT");
  assert.equal(out.gaugeLocation, "alert gauge");
});

test("normalizeFloodStatuses keeps a low risk when every gauge is normal", () => {
  const out = normalizeFloodStatuses([
    { severity: "SEVERITY_NORMAL" },
    { severity: "SEVERITY_NORMAL" },
  ]);
  assert.equal(out.risk, "low");
  assert.equal(out.severity, "SEVERITY_NORMAL");
});

test("normalizeFloodStatuses maps Google's NO_FLOODING severity to low risk", () => {
  const out = normalizeFloodStatuses([{ severity: "NO_FLOODING" }]);
  assert.equal(out.risk, "low");
  assert.equal(out.severity, "NO_FLOODING");
});

test("normalizeFloodStatuses never lets a normal gauge mask an unknown one", () => {
  const out = normalizeFloodStatuses([
    { severity: "SEVERITY_NORMAL" },
    { severity: "SEVERITY_UNKNOWN" },
  ]);
  assert.equal(out.risk, null);
  assert.equal(out.severity, "SEVERITY_UNKNOWN");
});

test("normalizeFloodStatuses ranks an unrecognised severity above normal", () => {
  const out = normalizeFloodStatuses([
    { severity: "SOMETHING_ELSE" },
    { severity: "SEVERITY_NORMAL" },
  ]);
  assert.equal(out.risk, null);
  assert.equal(out.severity, "SOMETHING_ELSE");
});

test("normalizeFloodStatuses ranks unknown severity above NO_FLOODING", () => {
  const out = normalizeFloodStatuses([
    { severity: "NO_FLOODING" },
    { severity: "SEVERITY_UNKNOWN" },
  ]);
  assert.equal(out.risk, null);
  assert.equal(out.severity, "SEVERITY_UNKNOWN");
});

test("normalizeFloodStatuses ignores null/undefined entries instead of throwing", () => {
  // A malformed gauge entry must not discard the whole live reading: the
  // remaining gauges are still ranked, and the caller keeps a real live result
  // instead of degrading to labeled simulated data.
  const withNullFirst = normalizeFloodStatuses([
    null,
    { severity: "SEVERITY_NORMAL" },
  ]);
  assert.equal(withNullFirst.risk, "low");
  assert.equal(withNullFirst.severity, "SEVERITY_NORMAL");

  const withNullLast = normalizeFloodStatuses([
    { severity: "SEVERITY_ALERT", gaugeLocation: "alert gauge" },
    undefined,
  ]);
  assert.equal(withNullLast.risk, "high");
  assert.equal(withNullLast.gaugeLocation, "alert gauge");
});

test("normalizeFloodStatuses returns null when every entry is invalid", () => {
  // No usable gauge -> null, so the caller falls back rather than reporting a
  // fabricated risk from a non-object element.
  assert.equal(normalizeFloodStatuses([null]), null);
  assert.equal(normalizeFloodStatuses([undefined]), null);
  assert.equal(normalizeFloodStatuses([null, undefined]), null);
  assert.equal(normalizeFloodStatuses(["nope", 42]), null);
});

test("isValidDistrict accepts known keys and rejects others", () => {
  for (const key of DISTRICT_KEYS) assert.equal(isValidDistrict(key), true);
  assert.equal(isValidDistrict("karachi"), false);
  assert.equal(isValidDistrict("__proto__"), false);
  assert.equal(isValidDistrict(""), false);
  assert.equal(isValidDistrict(null), false);
});

test("boundingBox builds a 4-vertex square around the district", () => {
  const box = boundingBox("nowshera");
  assert.equal(box.length, 4);
  assert.ok(
    box.every(
      (v) => typeof v.latitude === "number" && typeof v.longitude === "number",
    ),
  );
  assert.equal(boundingBox("nope"), null);
});

test("simulatedStatus is always flagged as simulated", () => {
  const s = simulatedStatus("nowshera");
  assert.equal(s.simulated, true);
  assert.equal(s.source, "simulated");
  assert.equal(s.risk, "high");
  assert.equal(s.discharge, 452000);
});

test("simulatedStatus maps each risk level to the matching severity", () => {
  const expected = {
    nowshera: "SEVERITY_ALERT",
    charsadda: "SEVERITY_WARNING",
    peshawar: "SEVERITY_WARNING",
    swat: "SEVERITY_NORMAL",
    mardan: "SEVERITY_NORMAL",
  };
  for (const [district, severity] of Object.entries(expected)) {
    assert.equal(simulatedStatus(district).severity, severity, district);
  }
});

test("boundingBox rejects inherited Object.prototype keys (#113)", () => {
  assert.equal(boundingBox("constructor"), null);
  assert.equal(boundingBox("__proto__"), null);
});

test("simulatedStatus never simulates an unknown district as a low all-clear (#113)", () => {
  for (const key of ["nope", "constructor", "__proto__"]) {
    const s = simulatedStatus(key);
    assert.equal(s.risk, null, `${key} risk`);
    assert.equal(s.severity, "SEVERITY_UNKNOWN", `${key} severity`);
    assert.equal(s.gaugeLocation, null, `${key} gaugeLocation`);
    assert.equal(s.simulated, true, `${key} simulated flag`);
    assert.equal(s.source, "simulated", `${key} source`);
  }
});

test("fetchLiveFloodStatus throws on a non-OK upstream response", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 403 });
  try {
    await assert.rejects(
      () => fetchLiveFloodStatus("swat", { apiKey: "fake" }),
      /403/,
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("a trailing slash in GOOGLE_FLOOD_BASE_URL does not double-slash the upstream URL (#141)", () => {
  const parsed = runInFreshProcess(
    { GOOGLE_FLOOD_BASE_URL: "https://staging.example/v1///" },
    `const urls = [];
     globalThis.fetch = async (url) => {
       urls.push(String(url));
       return { ok: true, json: async () => ({ floodStatuses: [] }) };
     };
     const { fetchLiveFloodStatus } = await import("./lib/floodStatus.js");
     await fetchLiveFloodStatus("nowshera", { apiKey: "k" });
     console.log(JSON.stringify({ url: urls[0] }));`,
  );
  assert.equal(
    parsed.url,
    "https://staging.example/v1/floodStatus:searchLatestFloodStatusByArea?key=k",
  );
});

test("the default upstream URL is unchanged when GOOGLE_FLOOD_BASE_URL is unset (#141)", () => {
  const parsed = runInFreshProcess(
    { GOOGLE_FLOOD_BASE_URL: "" },
    `const urls = [];
     globalThis.fetch = async (url) => {
       urls.push(String(url));
       return { ok: true, json: async () => ({ floodStatuses: [] }) };
     };
     const { fetchLiveFloodStatus } = await import("./lib/floodStatus.js");
     await fetchLiveFloodStatus("swat", { apiKey: "k" });
     console.log(JSON.stringify({ url: urls[0] }));`,
  );
  assert.equal(
    parsed.url,
    "https://floodforecasting.googleapis.com/v1/floodStatus:searchLatestFloodStatusByArea?key=k",
  );
});
