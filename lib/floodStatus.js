import { boundingBox, DISTRICTS } from "./districts.js";

// Google Flood Forecasting API severity -> Ailaan risk level.
// An unknown or unrecognised severity maps to null, never "low": "we don't know"
// must not be presented as a safe all-clear on a flood-warning product.
const SEVERITY_TO_RISK = {
  NO_FLOODING: "low",
  SEVERITY_NORMAL: "low",
  SEVERITY_WARNING: "medium",
  SEVERITY_ALERT: "high",
  SEVERITY_UNKNOWN: null,
};

export function severityToRisk(severity) {
  return Object.hasOwn(SEVERITY_TO_RISK, severity)
    ? SEVERITY_TO_RISK[severity]
    : null;
}

// Ranking used to pick the worst status in a multi-gauge response. A clear
// (NORMAL or NO_FLOODING) reading must never mask a worse one, and an
// unknown/unrecognised severity sits between NORMAL and WARNING so "we don't
// know" is never reported as a safe all-clear either.
const SEVERITY_RANK = {
  NO_FLOODING: 0,
  SEVERITY_NORMAL: 0,
  SEVERITY_ALERT: 3,
  SEVERITY_WARNING: 2,
};

function severityRank(severity) {
  return Object.hasOwn(SEVERITY_RANK, severity) ? SEVERITY_RANK[severity] : 1;
}

/**
 * Normalise a raw Google `floodStatuses[]` array into Ailaan's flat shape.
 * Returns null when Google has no status for the requested area, so the caller
 * can fall back to simulated data instead of reporting a false "all clear".
 *
 * A bounding box can cover several gauges, so the array may hold more than one
 * status. The most severe is chosen rather than the first, so a more severe
 * gauge in the same district is never masked by a clear one.
 */
export function normalizeFloodStatuses(floodStatuses) {
  if (!Array.isArray(floodStatuses) || floodStatuses.length === 0) return null;

  // A malformed entry (null/undefined, or a non-object) must not crash the
  // whole read: dropping the non-object entries lets the remaining gauges be
  // ranked normally, and an all-invalid array degrades to the unknown shape
  // instead of throwing away a real live reading for labeled simulated data.
  const entries = floodStatuses.filter(
    (status) => status !== null && typeof status === "object",
  );
  if (entries.length === 0) return null;

  const status = entries.reduce(
    (worst, current) =>
      severityRank(current?.severity) > severityRank(worst?.severity)
        ? current
        : worst,
    entries[0],
  );
  const inundationMapSet = status.inundationMapSet || [];
  return {
    risk: severityToRisk(status.severity),
    severity: status.severity || "SEVERITY_UNKNOWN",
    gaugeLocation: status.gaugeLocation || null,
    issuedTime: status.issuedTime || null,
    forecastTrend: status.forecastTrend || null,
    hasInundationMap: inundationMapSet.length > 0,
    source: "google-flood-forecasting",
  };
}

// A base URL pasted with a trailing slash (`…/v1/`) would otherwise build
// `…/v1//floodStatus:…`, which Google answers with 404 — and every district then
// degrades to simulated data with nothing looking broken (#141). Trim with a
// loop rather than a trailing-slash regex, which backtracks super-linearly.
function trimTrailingSlashes(value) {
  let base = value;
  while (base.endsWith("/")) base = base.slice(0, -1);
  return base;
}

const GOOGLE_BASE_URL = trimTrailingSlashes(
  process.env.GOOGLE_FLOOD_BASE_URL || "https://floodforecasting.googleapis.com/v1",
);

/**
 * Fetch and normalise the latest flood status for a district from Google.
 * Throws on transport/HTTP failure so the caller can decide how to degrade.
 */
export async function fetchLiveFloodStatus(districtKey, { apiKey, signal } = {}) {
  const url = `${GOOGLE_BASE_URL}/floodStatus:searchLatestFloodStatusByArea?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      loop: { vertices: boundingBox(districtKey) },
      includeNonQualityVerified: true,
    }),
    signal,
  });

  if (!response.ok) {
    throw new Error(`Google Flood API responded ${response.status}`);
  }
  const data = await response.json();
  return normalizeFloodStatuses(data.floodStatuses);
}

// Static, illustrative values. They are intentionally flagged as simulated and
// must never be presented to end users as live flood data.
const SIMULATED = {
  nowshera: { risk: "high", trend: "RISING", discharge: 452000 },
  charsadda: { risk: "medium", trend: "RISING", discharge: 318000 },
  peshawar: { risk: "medium", trend: "RISING", discharge: 244000 },
  swat: { risk: "low", trend: "STEADY", discharge: 176000 },
  mardan: { risk: "low", trend: "STEADY", discharge: 151000 },
};

const RISK_TO_SEVERITY = {
  high: "SEVERITY_ALERT",
  medium: "SEVERITY_WARNING",
  low: "SEVERITY_NORMAL",
};

export function simulatedStatus(districtKey) {
  // hasOwn guards inherited Object.prototype keys, and an unknown district must
  // never be simulated as "low": an unknown area is "unknown", not an all-clear (#113).
  const sim = Object.hasOwn(SIMULATED, districtKey)
    ? SIMULATED[districtKey]
    : { risk: null, trend: null, discharge: null };
  return {
    district: districtKey,
    risk: sim.risk,
    severity: RISK_TO_SEVERITY[sim.risk] || "SEVERITY_UNKNOWN",
    gaugeLocation: Object.hasOwn(DISTRICTS, districtKey)
      ? DISTRICTS[districtKey].name
      : null,
    issuedTime: null,
    forecastTrend: sim.trend,
    discharge: sim.discharge,
    hasInundationMap: false,
    source: "simulated",
    simulated: true,
  };
}
