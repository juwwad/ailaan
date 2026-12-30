// Versioned, deterministic risk ruleset.
//
// This is an UNAPPROVED placeholder. The severity -> risk mapping mirrors the
// shipped `severityToRisk` in lib/floodStatus.js; no numeric flood thresholds
// are invented here. Risk is derived only from a source's severity, never from
// free text. PDMA must replace `approved: false` and the version before any
// operational use — until then callers must treat every assessment as a draft.

export const RULESET_VERSION = "unapproved-0.1.0";
export const RULESET_APPROVED = false;

// Kept identical to `SEVERITY_TO_RISK` in lib/floodStatus.js. An unrecognised or
// missing severity maps to null, never "low": "we don't know" is not an
// all-clear on a flood-warning product. test/assess.test.js asserts this map
// cannot silently drift from the shipped one.
const SEVERITY_TO_RISK = Object.freeze({
  NO_FLOODING: "low",
  SEVERITY_NORMAL: "low",
  SEVERITY_WARNING: "medium",
  SEVERITY_ALERT: "high",
  SEVERITY_UNKNOWN: null,
});

export const UNAPPROVED_RULESET = Object.freeze({
  version: RULESET_VERSION,
  approved: RULESET_APPROVED,
  severityToRisk: SEVERITY_TO_RISK,
  // A downgrade is only applied after the lower level is seen this many
  // consecutive assessments; an upgrade applies immediately.
  downgradeConsecutiveAssessments: 2,
});

/**
 * Risk for a severity under `ruleset`. Unknown or unrecognised severities return
 * null. Reads only own keys so an inherited property cannot masquerade as a
 * known severity.
 */
export function riskForSeverity(severity, ruleset = UNAPPROVED_RULESET) {
  const map = ruleset?.severityToRisk ?? {};
  return Object.hasOwn(map, severity) ? map[severity] : null;
}
