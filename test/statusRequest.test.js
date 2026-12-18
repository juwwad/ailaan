import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  STATUS_REQUEST_TIMEOUT_MS,
  statusRequestSignal,
} from "../lib/statusRequest.js";

const hero = readFileSync(
  new URL("../components/Hero.js", import.meta.url),
  "utf8",
);

test("the status request is bounded by a positive timeout", () => {
  assert.ok(Number.isInteger(STATUS_REQUEST_TIMEOUT_MS));
  assert.ok(STATUS_REQUEST_TIMEOUT_MS > 0);
});

test("the signal aborts once the timeout elapses (#163)", async () => {
  const signal = statusRequestSignal(10);
  assert.ok(signal instanceof AbortSignal);
  assert.equal(signal.aborted, false);
  // AbortSignal.timeout()'s timer is unref'd on some Node versions, so it does
  // not keep the event loop alive by itself. Hold the test open until the abort
  // fires, with a bound so a regression fails instead of being cancelled.
  await new Promise((resolve) => {
    const fallback = setTimeout(resolve, 1000);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(fallback);
        resolve();
      },
      { once: true },
    );
  });
  assert.equal(signal.aborted, true);
});

test("a browser without AbortSignal.timeout keeps the request, not a throw (#163)", () => {
  const original = AbortSignal.timeout;
  delete AbortSignal.timeout;
  try {
    assert.equal(statusRequestSignal(), undefined);
  } finally {
    AbortSignal.timeout = original;
  }
});

test("the demo card passes the signal to its flood-status request (#163)", () => {
  assert.match(hero, /signal:\s*statusRequestSignal\(\)/);
});
