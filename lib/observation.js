// Canonical observation record shared by ingestion, storage and assessment.
//
// This module holds no thresholds and does no network or storage work: it only
// normalises and validates what a source told us, so provenance (which source,
// when it was issued) and freshness (when we fetched it) are first-class. Risk
// is derived from severity here, never accepted as a guess: an unrecognised
// severity becomes `null`, never `low`, on a flood-warning product.

import { createHash } from "node:crypto";
import { severityToRisk } from "./floodStatus.js";

export const SOURCE = Object.freeze({
  GOOGLE: "google-flood-forecasting",
  PDMA: "pdma",
});

const RISK_VALUES = new Set(["high", "medium", "low"]);

function isRisk(value) {
  return value === null || RISK_VALUES.has(value);
}

function toIso(value, field) {
  if (value === undefined || value === null || value === "") return null;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  if (Number.isNaN(ms)) throw new TypeError(`Invalid ${field}`);
  return new Date(ms).toISOString();
}

// Code-unit order, not locale order: the hash must be identical on every
// machine, and localeCompare depends on the runtime's locale data.
function byCodeUnit(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

// Deterministic JSON so the same payload always hashes the same regardless of
// key order. Array order is preserved because it is part of the value.
function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort(byCodeUnit);
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function hashPayload(value) {
  return createHash("sha256").update(stableStringify(value)).digest("hex");
}

// Dedupe key. Two identical readings of the same payload issued at the same
// source time collapse to one observation no matter how often they are polled.
export function observationId({ source, district, stationId, issuedAt, rawHash }) {
  return createHash("sha256")
    .update([source, district, stationId ?? "", issuedAt ?? "", rawHash ?? ""].join("|"))
    .digest("hex");
}

/**
 * Validate the shape of an observation. Reads only own properties, so an object
 * that inherits `source`/`district` from a prototype is rejected rather than
 * accepted on the strength of an inherited value.
 */
export function validateObservation(observation) {
  if (!observation || typeof observation !== "object") {
    return { ok: false, errors: ["observation is not an object"] };
  }

  const errors = [];
  const own = (key) => Object.hasOwn(observation, key);

  if (!own("district") || typeof observation.district !== "string" || !observation.district) {
    errors.push("district is required");
  }
  if (!own("source") || typeof observation.source !== "string" || !observation.source) {
    errors.push("source is required");
  }
  if (!own("fetchedAt") || !observation.fetchedAt) {
    errors.push("fetchedAt is required");
  } else if (Number.isNaN(Date.parse(observation.fetchedAt))) {
    errors.push("fetchedAt is not a valid time");
  }
  if (
    own("issuedAt") &&
    observation.issuedAt !== null &&
    Number.isNaN(Date.parse(observation.issuedAt))
  ) {
    errors.push("issuedAt is not a valid time");
  }
  if (!own("risk") || !isRisk(observation.risk)) {
    errors.push("risk must be high, medium, low or null");
  }
  if (own("hasInundationMap") && typeof observation.hasInundationMap !== "boolean") {
    errors.push("hasInundationMap must be a boolean");
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Build a validated, frozen observation.
 *
 * `risk` is normally derived from `severity`; callers that already hold an
 * approved risk (e.g. a PDMA bulletin) may pass it explicitly. Passing `null`
 * explicitly keeps the unknown state instead of re-deriving it.
 */
export function createObservation(input = {}) {
  const district = input.district;
  const source = input.source;
  const stationId = input.stationId ?? null;
  const severity = input.severity ?? null;
  const risk = input.risk === undefined ? severityToRisk(severity) : input.risk;
  const issuedAt = toIso(input.issuedAt, "issuedAt");
  const fetchedAt = toIso(input.fetchedAt, "fetchedAt");
  const rawHash = input.rawHash ?? null;

  const observation = {
    id: observationId({ source, district, stationId, issuedAt, rawHash }),
    district,
    source,
    stationId,
    severity,
    risk,
    issuedAt,
    fetchedAt,
    forecastTrend: input.forecastTrend ?? null,
    hasInundationMap: Boolean(input.hasInundationMap),
    rawHash,
  };

  const { ok, errors } = validateObservation(observation);
  if (!ok) throw new TypeError(`Invalid observation: ${errors.join("; ")}`);
  return Object.freeze(observation);
}

/** Build an observation from a single Google `floodStatuses[]` entry. */
export function fromGoogleStatus(status, { district, fetchedAt, rawHash } = {}) {
  const entry = status ?? {};
  const severity = entry.severity ?? null;
  return createObservation({
    district,
    source: SOURCE.GOOGLE,
    stationId: entry.gaugeLocation ?? null,
    severity,
    // Always derived from severity, never trusted from the caller.
    risk: severityToRisk(severity),
    issuedAt: entry.issuedTime ?? null,
    fetchedAt,
    forecastTrend: entry.forecastTrend ?? null,
    hasInundationMap: Boolean(
      entry.hasInundationMap ?? entry.inundationMapSet?.length,
    ),
    rawHash: rawHash ?? hashPayload(entry),
  });
}

/** Build an observation from the flattened shape `normalizeFloodStatuses` returns. */
export function fromNormalizedStatus(normalized, { district, fetchedAt } = {}) {
  const n = normalized ?? {};
  return createObservation({
    district,
    source: n.source ?? SOURCE.GOOGLE,
    stationId: n.gaugeLocation ?? null,
    severity: n.severity ?? null,
    risk: n.risk === undefined ? severityToRisk(n.severity) : n.risk,
    issuedAt: n.issuedTime ?? null,
    fetchedAt,
    forecastTrend: n.forecastTrend ?? null,
    hasInundationMap: Boolean(n.hasInundationMap),
    rawHash: hashPayload(n),
  });
}
