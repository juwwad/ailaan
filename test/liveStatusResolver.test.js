import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  BACKOFF_MESSAGE,
  NO_DATA_MESSAGE,
  createLiveFetcher,
  createResolveStatus,
} from "../lib/liveStatusResolver.js";
import {
  recordLiveFailure,
  resetLiveFailureCache,
  shouldAttemptLiveFetch,
} from "../lib/liveFailureCache.js";
import { simulatedStatus } from "../lib/floodStatus.js";

const WINDOW_MS = 30_000;
const liveReading = { risk: "high", source: "google-flood-forecasting" };

beforeEach(() => resetLiveFailureCache());

function fakeClock(start = 1_000_000) {
  let current = start;
  return {
    now: () => current,
    advance: (ms) => {
      current += ms;
    },
  };
}

function countingFetch(impl) {
  const calls = [];
  const fetchLive = async (district, options) => {
    calls.push({ district, options });
    return impl(district);
  };
  fetchLive.calls = calls;
  return fetchLive;
}

// --- createLiveFetcher (inside unstable_cache) ------------------------------

test("a successful fetch clears the backoff and returns the reading", async () => {
  const clock = fakeClock();
  const fetchLive = countingFetch(() => liveReading);
  const liveFetcher = createLiveFetcher({ fetchLive, now: clock.now, windowMs: WINDOW_MS });

  const result = await liveFetcher("swat");
  assert.deepEqual(result, { district: "swat", ...liveReading });
  assert.equal(shouldAttemptLiveFetch("swat", clock.now(), WINDOW_MS), true);
  assert.equal(fetchLive.calls.length, 1);
});

test("a failed fetch records the backoff so the next attempt is skipped (#157)", async () => {
  const clock = fakeClock();
  const fetchLive = countingFetch(() => {
    throw new Error("Google Flood API responded 500");
  });
  const liveFetcher = createLiveFetcher({ fetchLive, now: clock.now, windowMs: WINDOW_MS });

  await assert.rejects(() => liveFetcher("charsadda"), /responded 500/);
  assert.equal(shouldAttemptLiveFetch("charsadda", clock.now(), WINDOW_MS), false);

  // The cache's background revalidation during the window must not hit upstream.
  await assert.rejects(() => liveFetcher("charsadda"), new RegExp(BACKOFF_MESSAGE));
  assert.equal(fetchLive.calls.length, 1);

  clock.advance(WINDOW_MS);
  await assert.rejects(() => liveFetcher("charsadda"), /responded 500/);
  assert.equal(fetchLive.calls.length, 2);
});

test("no reading for the area records the backoff and reports no-data", async () => {
  const clock = fakeClock();
  const fetchLive = countingFetch(() => null);
  const liveFetcher = createLiveFetcher({ fetchLive, now: clock.now, windowMs: WINDOW_MS });

  await assert.rejects(() => liveFetcher("mardan"), new RegExp(NO_DATA_MESSAGE));
  assert.equal(shouldAttemptLiveFetch("mardan", clock.now(), WINDOW_MS), false);
});

// --- createResolveStatus (request path) -------------------------------------

test("a stale cache hit after a failed revalidation does not keep calling upstream (#157)", async () => {
  const clock = fakeClock();
  let healthy = true;
  const fetchLive = countingFetch(() => {
    if (!healthy) throw new Error("Google Flood API responded 500");
    return liveReading;
  });
  const liveFetcher = createLiveFetcher({ fetchLive, now: clock.now, windowMs: WINDOW_MS });

  // Mirrors unstable_cache: it serves the previous entry while revalidating, and
  // a failed revalidation does not reach the caller.
  let cached = null;
  const getCachedLive = async (district) => {
    try {
      cached = await liveFetcher(district);
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
    return cached;
  };

  const resolveStatus = createResolveStatus({
    getCachedLive,
    isConfigured: () => true,
    now: clock.now,
    windowMs: WINDOW_MS,
  });

  // 1. Prime the cache while the upstream is healthy.
  assert.equal((await resolveStatus("charsadda")).source, "google-flood-forecasting");
  assert.equal(fetchLive.calls.length, 1);

  // 2. The upstream breaks. This request still gets the stale entry, and the
  //    failed revalidation is recorded inside the cached fetcher.
  healthy = false;
  clock.advance(1_500);
  assert.equal((await resolveStatus("charsadda")).source, "google-flood-forecasting");
  assert.equal(fetchLive.calls.length, 2);

  // 3. Later requests back off instead of re-hitting Google on every request.
  clock.advance(1_000);
  assert.equal((await resolveStatus("charsadda")).simulated, true);
  assert.equal((await resolveStatus("charsadda")).simulated, true);
  assert.equal(fetchLive.calls.length, 2);
});

test("the request path never clears a backoff recorded by a failed fetch", async () => {
  const clock = fakeClock();
  const resolveStatus = createResolveStatus({
    getCachedLive: async () => ({ district: "swat", ...liveReading }),
    isConfigured: () => true,
    now: clock.now,
    windowMs: WINDOW_MS,
  });

  // A background revalidation failed and recorded the backoff, while the cache
  // would still hand out the stale entry.
  recordLiveFailure("swat", clock.now());

  const body = await resolveStatus("swat");
  assert.equal(body.source, "simulated");
  assert.equal(shouldAttemptLiveFetch("swat", clock.now(), WINDOW_MS), false);
});

test("an unconfigured API key serves the labelled fallback and logs it", async () => {
  const logged = [];
  const resolveStatus = createResolveStatus({
    getCachedLive: async () => {
      throw new Error("should not be called");
    },
    isConfigured: () => false,
    log: (district, category) => logged.push([district, category]),
  });

  const body = await resolveStatus("nowshera");
  assert.equal(body.source, "simulated");
  assert.equal(body.simulated, true);
  assert.deepEqual(logged, [["nowshera", "unconfigured"]]);
});

test("an upstream failure degrades to the labelled fallback with a log entry", async () => {
  const logged = [];
  const resolveStatus = createResolveStatus({
    getCachedLive: async () => {
      throw new Error("Google Flood API responded 500");
    },
    isConfigured: () => true,
    log: (district, category) => logged.push([district, category]),
  });

  const body = await resolveStatus("peshawar");
  assert.deepEqual(body, simulatedStatus("peshawar"));
  assert.deepEqual(logged, [["peshawar", "upstream-error"]]);
});

test("a no-data failure is logged as no-data", async () => {
  const logged = [];
  const resolveStatus = createResolveStatus({
    getCachedLive: async () => {
      throw new Error(NO_DATA_MESSAGE);
    },
    isConfigured: () => true,
    log: (district, category) => logged.push([district, category]),
  });

  await resolveStatus("mardan");
  assert.deepEqual(logged, [["mardan", "no-data"]]);
});
