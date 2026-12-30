// PDMA advisory ingestion: text in, observations out, nothing guessed.
//
// The real bulletin format, cadence and reuse permission are unconfirmed
// (human gate on #182), so this adapter parses only forms it can state
// explicitly: a district name we know, and an explicit alert level label. Every
// other line is dropped and its reason logged. No OCR and no PDF library is
// involved: the caller supplies already-extracted text.

import { DISTRICTS } from "./districts.js";
import { createObservation, hashPayload } from "./observation.js";
import { recordObservations } from "./ingest.js";

// Bump when the parsing rules change, so stored raw hashes stay distinguishable.
export const PDMA_FORMAT_VERSION = "unconfirmed-v0";

// UNAPPROVED placeholder. PDMA has not confirmed its level vocabulary, so this
// maps only labelled levels onto the severity names the rest of the app already
// uses, and only so risk can be derived from severity in one place. A label
// outside this table is unknown, never low.
export const PDMA_LEVELS = Object.freeze({
  "1": "SEVERITY_NORMAL",
  "2": "SEVERITY_WARNING",
  "3": "SEVERITY_ALERT",
});

export const PDMA_NAMED_LEVELS = Object.freeze({
  low: "SEVERITY_NORMAL",
  medium: "SEVERITY_WARNING",
  high: "SEVERITY_ALERT",
});

const LEVEL_LABEL = /\blevel\s*(\d+)\b/i;
const NAMED_LEVEL = /\bseverity\s*[:-]\s*(low|medium|high)\b/i;
// Read the date and time first, then the zone from what immediately follows, so
// a zone mentioned elsewhere in the bulletin cannot attach to this timestamp.
const DATE_TIME = /\b(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2}))?/;
const ZONE = /^\s*(Z|[+-]\d{2}:?\d{2}|PKT)\b/;

// Pakistan Standard Time is a fixed +05:00 with no daylight saving, so a
// timestamp explicitly marked PKT converts without guessing an offset. An
// unmarked time stays unknown rather than assumed local.
const PKT_OFFSET = "+05:00";

function normaliseZone(zone) {
  if (zone === "Z") return "Z";
  return zone.includes(":") ? zone : `${zone.slice(0, 3)}:${zone.slice(3)}`;
}

/** Issue time, or null when the text does not state one unambiguously. */
export function parseIssuedAt(text) {
  const source = text ?? "";
  const match = DATE_TIME.exec(source);
  if (!match) return { issuedAt: null, reason: "issued-time-missing" };
  const [, date, time, seconds = "00"] = match;
  const zone = ZONE.exec(source.slice(match.index + match[0].length))?.[1] ?? null;

  let offset = null;
  if (zone === "PKT") offset = PKT_OFFSET;
  else if (zone) offset = normaliseZone(zone);

  if (!offset) return { issuedAt: null, reason: "issued-time-without-offset" };
  return { issuedAt: `${date}T${time}:${seconds}${offset}`, reason: null };
}

// Whole-word, case-insensitive district lookup. Matching a substring would let
// "Charsadda" match inside a longer word and invent a district.
function districtsIn(line) {
  const found = [];
  for (const [key, { name }] of Object.entries(DISTRICTS)) {
    if (new RegExp(String.raw`\b${name}\b`, "i").test(line)) found.push(key);
  }
  return found;
}

function severityIn(line) {
  const labels = [];
  const level = LEVEL_LABEL.exec(line);
  if (level) labels.push(PDMA_LEVELS[level[1]] ?? null);
  const named = NAMED_LEVEL.exec(line);
  if (named) labels.push(PDMA_NAMED_LEVELS[named[1].toLowerCase()] ?? null);
  if (labels.length === 0) return { severity: null, reason: "unknown-level" };
  const unique = [...new Set(labels)];
  if (unique.length > 1) return { severity: null, reason: "conflicting-level" };
  if (unique[0] === null) return { severity: null, reason: "unknown-level" };
  return { severity: unique[0], reason: null };
}

/**
 * Parse already-extracted advisory text into observations.
 *
 * Returns `{ observations, dropped }`. `dropped` holds one entry per rejected
 * line with a machine-readable reason; each distinct reason is logged once, so
 * an operator can see that a bulletin format changed without the log repeating
 * per line.
 */
export function parsePdmaAdvisory(text, { fetchedAt, log = console.warn } = {}) {
  if (!fetchedAt) throw new TypeError("fetchedAt is required");
  const dropped = [];
  const observations = [];

  if (typeof text !== "string" || text.trim() === "") {
    dropped.push({ line: null, reason: "empty-text" });
    log("[pdma-ingest] dropped advisory text: reason=empty-text");
    return { observations, dropped };
  }

  const { issuedAt, reason: timeReason } = parseIssuedAt(text);
  const rawHash = hashPayload({ format: PDMA_FORMAT_VERSION, text });

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const districts = districtsIn(line);
    if (districts.length === 0) continue;
    if (districts.length > 1) {
      dropped.push({ line, reason: "multiple-districts" });
      continue;
    }
    const { severity, reason } = severityIn(line);
    if (!severity) {
      dropped.push({ line, reason });
      continue;
    }
    observations.push(
      createObservation({
        district: districts[0],
        source: "pdma",
        severity,
        issuedAt,
        fetchedAt,
        rawHash,
      }),
    );
  }

  if (timeReason) dropped.push({ line: null, reason: timeReason });
  for (const reason of new Set(dropped.map((entry) => entry.reason))) {
    log(`[pdma-ingest] dropped advisory text: reason=${reason}`);
  }
  return { observations, dropped };
}

/** Parse and persist in one call, mirroring `ingestGoogleInto`. */
export async function ingestPdmaInto(store, text, context = {}) {
  const { observations, dropped } = parsePdmaAdvisory(text, context);
  const counts = await recordObservations(store, observations);
  return { observations, dropped, ...counts };
}
