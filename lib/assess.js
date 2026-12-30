// Deterministic assessment core.
//
// `assess` turns one or more observations into a single risk decision under a
// versioned ruleset. It is a pure function: the same arguments (including
// `now`) always produce the same result, and the only risk values it can emit
// are the ruleset's own — never a guess from free text. Freshness and conflict
// are reported so callers can show honest state instead of a false all-clear.

import { isStale, MAX_READING_AGE_MS } from "./alerts.js";
import { riskForSeverity, UNAPPROVED_RULESET } from "./ruleset.js";

const RISK_RANK = Object.freeze({ low: 0, medium: 1, high: 2 });

function rank(risk) {
  return Object.hasOwn(RISK_RANK, risk) ? RISK_RANK[risk] : -1;
}

// Risk for one observation under the ruleset. Severity is authoritative; an
// explicit risk is used only when no severity is present, so an approved
// bulletin risk is not dropped but a guess is never invented.
function observationRisk(observation, ruleset) {
  if (observation.severity !== undefined && observation.severity !== null) {
    return riskForSeverity(observation.severity, ruleset);
  }
  return rank(observation.risk) >= 0 ? observation.risk : null;
}

// Choose the freshest reading that carries a known risk, without letting a
// stale reading or a clear one mask a worse current one. Unknown-severity
// readings never become a risk.
function pickRepresentative(observations, now, maxAgeMs, ruleset) {
  const list = (Array.isArray(observations) ? observations : []).filter(
    (o) => o && typeof o === "object",
  );
  if (list.length === 0) {
    return { observation: null, risk: null, freshness: "missing", knownRisks: new Set() };
  }
  const fresh = list.filter((o) => !isStale(o.issuedAt, now, maxAgeMs));
  const pool = fresh.length > 0 ? fresh : list;
  const freshness = fresh.length > 0 ? "fresh" : "stale";
  const scored = pool.map((o) => ({ observation: o, risk: observationRisk(o, ruleset) }));
  const known = scored.filter((x) => x.risk !== null);
  const knownRisks = new Set(known.map((x) => x.risk));
  let chosen = null;
  for (const x of known) {
    if (!chosen || rank(x.risk) > rank(chosen.risk)) chosen = x;
  }
  const rep = chosen ?? { observation: pool[0], risk: null };
  return { observation: rep.observation, risk: rep.risk, freshness, knownRisks };
}

// Downgrade hysteresis: a lower level is held at the previous level until it
// has been seen `downgradeConsecutiveAssessments` times in a row. Upgrades and
// unchanged levels apply at once.
function applyHysteresis({ rawRisk, previous, ruleset }) {
  const threshold = ruleset.downgradeConsecutiveAssessments ?? 1;
  const prevRisk = rank(previous?.risk) >= 0 ? previous.risk : null;
  if (prevRisk === null) return { risk: rawRisk, pendingDowngrade: null };
  if (rank(rawRisk) >= rank(prevRisk)) return { risk: rawRisk, pendingDowngrade: null };
  const prev = previous?.pendingDowngrade;
  const count = prev && prev.risk === rawRisk ? prev.count + 1 : 1;
  if (count >= threshold) return { risk: rawRisk, pendingDowngrade: null };
  return { risk: prevRisk, pendingDowngrade: { risk: rawRisk, count } };
}

function describe({ risk, severity, source, conflict, pendingDowngrade, ruleset }) {
  let text = `fresh ${severity ?? "unknown"} from ${source ?? "unknown"} -> ${risk}`;
  if (pendingDowngrade) {
    text += `; downgrade to ${pendingDowngrade.risk} held ${pendingDowngrade.count}/${ruleset.downgradeConsecutiveAssessments}`;
  }
  if (conflict) text += "; sources disagree";
  return text;
}

/**
 * Assess one district from its observations.
 *
 * @param {object} input
 * @param {string} [input.district]
 * @param {Array} [input.observations] observation records (see lib/observation.js)
 * @param {object|null} [input.previousAssessment] prior result, for hysteresis
 * @param {number} [input.now] evaluation time in ms (pass it for purity)
 * @param {object} [input.ruleset] override the UNAPPROVED placeholder
 * @returns {{district, risk, severity, reason, freshness, conflict, rulesetVersion, pendingDowngrade}}
 */
export function assess({
  district,
  observations = [],
  previousAssessment = null,
  now = Date.now,
  ruleset = UNAPPROVED_RULESET,
} = {}) {
  const maxAgeMs = ruleset.maxReadingAgeMs ?? MAX_READING_AGE_MS;
  const { observation, risk: rawRisk, freshness, knownRisks } = pickRepresentative(
    observations,
    now,
    maxAgeMs,
    ruleset,
  );
  const conflict = knownRisks.size > 1;
  const severity = observation?.severity ?? null;
  const source = observation?.source ?? null;

  let risk = null;
  let pendingDowngrade = null;
  let reason;

  if (freshness === "missing") {
    reason = "no observations";
  } else if (freshness === "stale") {
    // A stale reading is not a current warning: report no risk, keep the
    // severity only as provenance.
    reason = `stale ${severity ?? "unknown"} reading; not current`;
  } else if (rawRisk === null) {
    // Unknown severity is never an all-clear.
    reason = `unknown severity ${severity ?? "(none)"}; not assessed as low`;
  } else {
    const hysteretic = applyHysteresis({ rawRisk, previous: previousAssessment, ruleset });
    risk = hysteretic.risk;
    pendingDowngrade = hysteretic.pendingDowngrade;
    reason = describe({ risk, severity, source, conflict, pendingDowngrade, ruleset });
  }

  return {
    district: district ?? observation?.district ?? null,
    risk,
    severity,
    reason,
    freshness,
    conflict,
    rulesetVersion: ruleset.version,
    pendingDowngrade,
  };
}
