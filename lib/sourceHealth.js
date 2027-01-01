// Source health (#185).
//
// Observability, not risk. Nothing here can raise or lower a flood risk: it only
// answers "is each upstream source actually delivering, and how often are we
// serving labelled sample data because it was not". That matters because a feed
// that has silently stopped and a feed that is healthy look identical to a
// caller that only sees the current response.
//
// Everything is a pure function over plain event records, so the same summary
// can be computed in a test from fixtures and in production from whatever the
// ingestion path recorded. No clock, network or storage is touched at import.

import { SOURCE } from "./observation.js";

/** Default window for the counts. Long enough to span a day of polling. */
export const HEALTH_WINDOW_MS = 24 * 60 * 60 * 1000;

export const HEALTH_OUTCOME = Object.freeze({
  SUCCESS: "success",
  FAILURE: "failure",
  // We served labelled sample data because the live source did not answer.
  FALLBACK: "fallback",
});

const OUTCOMES = new Set(Object.values(HEALTH_OUTCOME));

// Code-unit order, not locale order: the summary must be identical on every
// machine, and localeCompare depends on the runtime's locale data.
function byCodeUnit(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function isObject(value) {
  return Boolean(value) && typeof value === "object";
}

/**
 * Validate and normalise one health event.
 *
 * `at` is stored as an ISO string so a summary built from fixtures and one
 * built from live records compare equal. An event that cannot be placed in time
 * is rejected rather than silently counted at the epoch.
 */
export function normalizeHealthEvent(event) {
  if (!isObject(event)) throw new TypeError("health event must be an object");
  const { source, outcome } = event;
  if (typeof source !== "string" || !source) {
    throw new TypeError("health event.source is required");
  }
  if (!OUTCOMES.has(outcome)) {
    throw new TypeError(`health event.outcome must be one of ${[...OUTCOMES].join(", ")}`);
  }
  const ms = event.at instanceof Date ? event.at.getTime() : Date.parse(event.at);
  if (Number.isNaN(ms)) throw new TypeError("health event.at must be a valid time");
  return Object.freeze({ source, outcome, at: new Date(ms).toISOString() });
}

function emptySummary(source) {
  return {
    source,
    lastSuccessAt: null,
    lastFailureAt: null,
    lastFallbackAt: null,
    successCount: 0,
    failureCount: 0,
    fallbackCount: 0,
    failuresSinceLastSuccess: 0,
    degraded: true,
  };
}

function latest(current, candidate) {
  if (current === null) return candidate;
  return Date.parse(candidate) > Date.parse(current) ? candidate : current;
}

/**
 * Summarise per-source health over a window.
 *
 * A source is `degraded` when nothing succeeded inside the window, or when its
 * most recent attempt failed after its most recent success. A source we have
 * heard nothing from counts as degraded: silence is not health on a feed whose
 * absence would otherwise look like a normal page load.
 *
 * @param {Array} events health events (`{source, outcome, at}`)
 * @param {object} [options]
 * @param {number} [options.now] window end in ms (pass it for purity)
 * @param {number} [options.windowMs]
 * @param {string[]} [options.sources] sources to always list, even with no events
 * @returns {{windowMs: number, since: string, sources: Array}}
 */
export function summarizeSourceHealth(
  events,
  { now = Date.now(), windowMs = HEALTH_WINDOW_MS, sources = Object.values(SOURCE) } = {},
) {
  if (!Number.isFinite(now)) throw new TypeError("now must be a finite time");
  if (!Number.isFinite(windowMs) || windowMs < 0) {
    throw new TypeError("windowMs must be a non-negative number");
  }
  const since = now - windowMs;

  const summary = new Map();
  for (const source of Array.isArray(sources) ? sources : []) {
    if (typeof source === "string" && source) summary.set(source, emptySummary(source));
  }

  const normalized = (Array.isArray(events) ? events : [])
    .filter(isObject)
    .map(normalizeHealthEvent)
    .filter((event) => Date.parse(event.at) >= since)
    // Oldest first, so the trailing-failure count below is a simple walk and
    // two events at the same instant order by outcome then source.
    .sort((a, b) => {
      const byTime = Date.parse(a.at) - Date.parse(b.at);
      if (byTime !== 0) return byTime;
      const byOutcome = byCodeUnit(a.outcome, b.outcome);
      if (byOutcome !== 0) return byOutcome;
      return byCodeUnit(a.source, b.source);
    });

  for (const event of normalized) {
    if (!summary.has(event.source)) summary.set(event.source, emptySummary(event.source));
    const entry = summary.get(event.source);
    if (event.outcome === HEALTH_OUTCOME.SUCCESS) {
      entry.successCount += 1;
      entry.lastSuccessAt = latest(entry.lastSuccessAt, event.at);
    } else if (event.outcome === HEALTH_OUTCOME.FAILURE) {
      entry.failureCount += 1;
      entry.lastFailureAt = latest(entry.lastFailureAt, event.at);
    } else {
      entry.fallbackCount += 1;
      entry.lastFallbackAt = latest(entry.lastFallbackAt, event.at);
    }
  }

  const results = [...summary.values()].map((entry) => {
    const lastSuccessMs = entry.lastSuccessAt === null ? null : Date.parse(entry.lastSuccessAt);
    const lastFailureMs = entry.lastFailureAt === null ? null : Date.parse(entry.lastFailureAt);
    // A failure only counts while it is newer than the last success; an older
    // failure is history, not a current problem.
    const failingNow =
      lastFailureMs !== null && (lastSuccessMs === null || lastFailureMs > lastSuccessMs);
    return Object.freeze({
      ...entry,
      failuresSinceLastSuccess: failingNow ? entry.failureCount : 0,
      degraded: lastSuccessMs === null || failingNow,
    });
  });

  results.sort((a, b) => byCodeUnit(a.source, b.source));

  return {
    windowMs,
    since: new Date(since).toISOString(),
    sources: results,
  };
}

/**
 * Last successful delivery per source, read from stored observations.
 *
 * A stored observation is proof the source answered at its `fetchedAt`, so this
 * derives "last success" from what the observation store already holds without
 * a second bookkeeping table. Failure and fallback counts are not derivable
 * this way — they need `summarizeSourceHealth` events.
 *
 * @param {Array} observations stored observation records
 * @param {object} [options]
 * @param {string[]} [options.sources]
 * @returns {Array<{source: string, lastSuccessAt: string|null, readings: number}>}
 */
export function lastSuccessFromObservations(
  observations,
  { sources = Object.values(SOURCE) } = {},
) {
  const bySource = new Map();
  for (const source of Array.isArray(sources) ? sources : []) {
    if (typeof source === "string" && source) {
      bySource.set(source, { source, lastSuccessAt: null, readings: 0 });
    }
  }

  for (const observation of Array.isArray(observations) ? observations : []) {
    if (!isObject(observation)) continue;
    const source = observation.source;
    if (typeof source !== "string" || !source) continue;
    const fetchedMs = Date.parse(observation.fetchedAt);
    if (Number.isNaN(fetchedMs)) continue;
    if (!bySource.has(source)) {
      bySource.set(source, { source, lastSuccessAt: null, readings: 0 });
    }
    const entry = bySource.get(source);
    entry.readings += 1;
    entry.lastSuccessAt = latest(entry.lastSuccessAt, new Date(fetchedMs).toISOString());
  }

  return [...bySource.values()]
    .map((entry) => Object.freeze(entry))
    .sort((a, b) => byCodeUnit(a.source, b.source));
}

/**
 * Collect health events in memory and summarise them on demand. This is the
 * recording half of the module: ingestion calls `recordSuccess`/`recordFailure`
 * and the dashboard or an eval harness reads `snapshot()`. It holds no
 * thresholds and decides no risk.
 */
export function createSourceHealthLog({ initial = [] } = {}) {
  const events = (Array.isArray(initial) ? initial : []).map(normalizeHealthEvent);

  function record(event) {
    events.push(normalizeHealthEvent(event));
    return events.length;
  }

  return {
    record,
    recordSuccess(source, at) {
      return record({ source, outcome: HEALTH_OUTCOME.SUCCESS, at });
    },
    recordFailure(source, at) {
      return record({ source, outcome: HEALTH_OUTCOME.FAILURE, at });
    },
    recordFallback(source, at) {
      return record({ source, outcome: HEALTH_OUTCOME.FALLBACK, at });
    },
    events() {
      return events.map((event) => ({ ...event }));
    },
    snapshot(options) {
      return summarizeSourceHealth(events, options);
    },
  };
}
