// Negative cache for failed live flood fetches (#137).
//
// `unstable_cache` only stores successful results, so during a Google outage
// every request retried upstream — each with the full `UPSTREAM_TIMEOUT_MS`
// budget — and burned quota exactly when recovery mattered. This bounds live
// attempts to at most one per district per short window. While a district is
// backing off, the caller serves the simulated fallback, which stays clearly
// labelled (`source: "simulated"`, `simulated: true`); the cache never causes
// stale live data to be presented as a current warning.

export const DEFAULT_FAILURE_WINDOW_MS = 30_000;

// district -> timestamp (ms) of the last recorded live-fetch failure.
const failures = new Map();

/**
 * Whether a live fetch should be attempted for `district` at `now`. True when no
 * recent failure is recorded, or when the backoff window has elapsed.
 */
export function shouldAttemptLiveFetch(
  district,
  now = Date.now(),
  windowMs = DEFAULT_FAILURE_WINDOW_MS,
) {
  const lastFailure = failures.get(district);
  if (lastFailure === undefined) return true;
  return now - lastFailure >= windowMs;
}

/** Record a failed live fetch so subsequent requests back off for one window. */
export function recordLiveFailure(district, now = Date.now()) {
  failures.set(district, now);
}

/** Clear the backoff for `district` after a successful live fetch. */
export function clearLiveFailure(district) {
  failures.delete(district);
}

// Test-only: forget all recorded failures so each test starts clean.
export function resetLiveFailureCache() {
  failures.clear();
}
