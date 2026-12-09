import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_FAILURE_WINDOW_MS,
  clearLiveFailure,
  recordLiveFailure,
  resetLiveFailureCache,
  shouldAttemptLiveFetch,
} from "../lib/liveFailureCache.js";
import { simulatedStatus } from "../lib/floodStatus.js";

beforeEach(() => resetLiveFailureCache());

// Mirrors resolveStatus() in the route handler: attempt upstream only when the
// negative cache allows it, record a failure, and return the labelled fallback.
function attemptLive(district, now, windowMs) {
  if (!shouldAttemptLiveFetch(district, now, windowMs)) {
    return { attempted: false, body: simulatedStatus(district) };
  }
  recordLiveFailure(district, now);
  return { attempted: true, body: simulatedStatus(district) };
}

test("a simulated upstream failure triggers at most one attempt per window (#137)", () => {
  const windowMs = 30_000;
  const t0 = 1_000_000;

  assert.equal(attemptLive("swat", t0, windowMs).attempted, true);
  assert.equal(attemptLive("swat", t0 + 1_000, windowMs).attempted, false);
  assert.equal(attemptLive("swat", t0 + 29_999, windowMs).attempted, false);
  // The window has elapsed: exactly one new attempt is allowed.
  assert.equal(attemptLive("swat", t0 + 30_000, windowMs).attempted, true);
  assert.equal(attemptLive("swat", t0 + 30_001, windowMs).attempted, false);
});

test("the fallback stays clearly labelled as simulated while backing off", () => {
  const t0 = 5_000_000;
  attemptLive("nowshera", t0);
  const backedOff = attemptLive("nowshera", t0 + 1_000);
  assert.equal(backedOff.attempted, false);
  assert.equal(backedOff.body.source, "simulated");
  assert.equal(backedOff.body.simulated, true);
});

test("the backoff is per district, not global", () => {
  const t0 = 2_000_000;
  recordLiveFailure("swat", t0);
  assert.equal(shouldAttemptLiveFetch("swat", t0 + 1_000), false);
  assert.equal(shouldAttemptLiveFetch("mardan", t0 + 1_000), true);
});

test("a successful fetch clears the backoff so recovery is immediate", () => {
  const t0 = 3_000_000;
  recordLiveFailure("peshawar", t0);
  assert.equal(shouldAttemptLiveFetch("peshawar", t0 + 1_000), false);
  clearLiveFailure("peshawar");
  assert.equal(shouldAttemptLiveFetch("peshawar", t0 + 1_000), true);
});

test("no recorded failure means a live attempt is allowed", () => {
  assert.equal(shouldAttemptLiveFetch("charsadda", 0), true);
});

test("the default window is 30 seconds", () => {
  assert.equal(DEFAULT_FAILURE_WINDOW_MS, 30_000);
});
