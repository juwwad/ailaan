// Live-status resolution for `POST /api/flood-status`, extracted from the route
// so it can be unit-tested without Next.js.
//
// The #137 per-district backoff has to be recorded where the upstream call
// actually happens. `unstable_cache` serves a stale entry while it revalidates in
// the background and swallows a failed revalidation, so a failure recorded only
// in the request path is never reached for a district that already has a cached
// live reading — every request then kept calling upstream during an outage
// (#157). Both halves therefore live here: `createLiveFetcher` (the function
// wrapped by `unstable_cache`) owns the bookkeeping, and `createResolveStatus`
// owns the labelled fallback.

import { fetchLiveFloodStatus, simulatedStatus } from "./floodStatus.js";
import { logLiveFailure } from "./liveFailureLog.js";
import {
  clearLiveFailure,
  recordLiveFailure,
  shouldAttemptLiveFetch,
} from "./liveFailureCache.js";

export const NO_DATA_MESSAGE = "No live flood status for area";

// Thrown instead of calling upstream while a district backs off. Distinguished
// from a real failure so it never re-records (and so never extends) the window.
export const BACKOFF_MESSAGE = "Live fetch is backing off after a recent failure";

/**
 * Build the function `unstable_cache` wraps around the live fetch.
 *
 * Only successful, normalised readings are returned, so the cache never freezes
 * the simulated fallback. A backoff window that has not elapsed short-circuits
 * before the network call, which is what bounds upstream traffic during an
 * outage — including for background revalidations of a stale entry.
 */
export function createLiveFetcher({
  fetchLive = fetchLiveFloodStatus,
  timeoutMs = 10000,
  now = Date.now,
  windowMs,
} = {}) {
  return async function liveFetcher(district) {
    if (!shouldAttemptLiveFetch(district, now(), windowMs)) {
      throw new Error(BACKOFF_MESSAGE);
    }

    let normalized;
    try {
      normalized = await fetchLive(district, {
        apiKey: process.env.GOOGLE_FLOOD_API_KEY,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      recordLiveFailure(district, now());
      throw error;
    }

    // No reading for the area: degrade to the labelled simulated fallback rather
    // than reporting a false all-clear, and back off like any other failure.
    if (!normalized) {
      recordLiveFailure(district, now());
      throw new Error(NO_DATA_MESSAGE);
    }

    clearLiveFailure(district);
    return { district, ...normalized };
  };
}

/**
 * Build `resolveStatus(district)` for the route handler.
 *
 * `getCachedLive` is the `unstable_cache`-wrapped fetcher. The request path only
 * reads the cache; it must not clear the backoff, because a cache hit can be a
 * stale entry whose background revalidation just failed (#157).
 */
export function createResolveStatus({
  getCachedLive,
  isConfigured = () => Boolean(process.env.GOOGLE_FLOOD_API_KEY),
  simulate = simulatedStatus,
  log = logLiveFailure,
  now = Date.now,
  windowMs,
} = {}) {
  return async function resolveStatus(district) {
    if (!isConfigured()) {
      log(district, "unconfigured");
      return simulate(district);
    }

    // While a district is backing off after a recent failure, skip upstream
    // entirely and serve the labelled simulated fallback (#137).
    if (!shouldAttemptLiveFetch(district, now(), windowMs)) {
      return simulate(district);
    }

    try {
      return await getCachedLive(district);
    } catch (error) {
      const backingOff = error?.message === BACKOFF_MESSAGE;
      if (!backingOff) recordLiveFailure(district, now());
      log(district, error?.message === NO_DATA_MESSAGE ? "no-data" : "upstream-error");
      return simulate(district);
    }
  };
}
