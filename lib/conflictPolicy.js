// Multi-source conflict policy (#184).
//
// When two sources disagree about one district the decision must be fixed and
// auditable, so it lives here as one pure function rather than as a tie-break
// buried in a caller. The policy is: the most severe fresh reading wins, the
// result is flagged `conflict`, and every contributing source is listed so a
// reader can see what disagreed. A conflict never resolves to "safe", and a
// stale reading is never reported as a current risk.

import { isStale, MAX_READING_AGE_MS } from "./alerts.js";

// UNAPPROVED placeholder, like the Phase 1 ruleset: it carries no flood
// thresholds, only the precedence order PDMA still has to confirm.
export const CONFLICT_POLICY = Object.freeze({
  version: "unapproved-0.1.0",
  approved: false,
  rule: "most-severe-wins",
  maxReadingAgeMs: MAX_READING_AGE_MS,
});

const RISK_RANK = Object.freeze({ low: 0, medium: 1, high: 2 });

function rank(risk) {
  return Object.hasOwn(RISK_RANK, risk) ? RISK_RANK[risk] : -1;
}

function isObject(value) {
  return Boolean(value) && typeof value === "object";
}

// Code-unit order, not locale order, so the listing is identical everywhere.
function byCodeUnit(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function readingTimeMs(observation) {
  const parsed = Date.parse(observation.issuedAt ?? observation.fetchedAt);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function sourceKey(observation) {
  return typeof observation.source === "string" && observation.source
    ? observation.source
    : "unknown";
}

// One contributor per source: the worst reading it reported. Two gauges from
// the same source are one voice in a conflict, not two.
function worstPerSource(observations) {
  const bySource = new Map();
  for (const observation of observations) {
    const key = sourceKey(observation);
    const risk = observation.risk ?? null;
    const current = bySource.get(key);
    if (!current) {
      bySource.set(key, {
        source: key,
        risk,
        severity: observation.severity ?? null,
        issuedAt: observation.issuedAt ?? null,
        observation,
      });
    } else if (rank(risk) > rank(current.risk)) {
      bySource.set(key, {
        source: key,
        risk,
        severity: observation.severity ?? null,
        issuedAt: observation.issuedAt ?? null,
        observation,
      });
    }
  }
  return [...bySource.values()];
}

// Worst risk first, then newest reading, then source name. An explicit
// comparator keeps the order deterministic (and the sort stable across
// engines) instead of relying on insertion order.
function compareContributors(a, b) {
  const byRisk = rank(b.risk) - rank(a.risk);
  if (byRisk !== 0) return byRisk;
  const byTime = readingTimeMs(b.observation) - readingTimeMs(a.observation);
  if (byTime !== 0) return byTime;
  return byCodeUnit(a.source, b.source);
}

function publicContributor({ source, risk, severity, issuedAt }) {
  return { source, risk, severity, issuedAt };
}

function reasonFor({ freshness, risk, contributors }) {
  if (freshness === "stale") {
    return "stale readings only; not a current risk";
  }
  if (risk === null) {
    return "no source reported a known risk; not assessed as low";
  }
  const parts = contributors
    .filter((c) => c.risk !== null)
    .map((c) => `${c.source} ${c.risk}`);
  const conflict = new Set(contributors.map((c) => c.risk)).size > 1;
  return conflict
    ? `sources disagree (${parts.join(", ")}); most severe wins`
    : `${parts.join(", ")}; sources agree`;
}

/**
 * Resolve one district's readings from several sources under the conflict
 * policy.
 *
 * @param {Array} observations observation records (see lib/observation.js)
 * @param {object} [options]
 * @param {number} [options.now] evaluation time in ms (pass it for purity)
 * @param {object} [options.policy] override the UNAPPROVED placeholder
 * @returns {{risk, severity, conflict, sources, freshness, reason, policyVersion}}
 */
export function resolveConflict(observations, { now = Date.now(), policy = CONFLICT_POLICY } = {}) {
  const maxAgeMs = policy?.maxReadingAgeMs ?? MAX_READING_AGE_MS;
  const list = (Array.isArray(observations) ? observations : []).filter(isObject);

  if (list.length === 0) {
    return {
      risk: null,
      severity: null,
      conflict: false,
      sources: [],
      freshness: "missing",
      reason: "no observations",
      policyVersion: policy.version,
    };
  }

  const fresh = list.filter((o) => !isStale(o.issuedAt, now, maxAgeMs));
  const freshness = fresh.length > 0 ? "fresh" : "stale";
  const contributors = worstPerSource(fresh.length > 0 ? fresh : list).sort(
    compareContributors,
  );

  const selected = freshness === "fresh" && rank(contributors[0].risk) >= 0
    ? contributors[0]
    : null;
  const knownRisks = new Set(
    contributors.filter((c) => c.risk !== null).map((c) => c.risk),
  );

  return {
    risk: selected ? selected.risk : null,
    severity: selected ? selected.severity : null,
    conflict: knownRisks.size > 1,
    sources: contributors.map(publicContributor),
    freshness,
    reason: reasonFor({ freshness, risk: selected ? selected.risk : null, contributors }),
    policyVersion: policy.version,
  };
}
