import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bucketCount,
  checkRateLimit,
  clientKeyFromHeaders,
  RATE_LIMIT,
} from "../lib/rateLimit.js";
import { runInFreshProcess } from "../test-helpers/runInFreshProcess.js";

test("allows requests up to the limit, then denies", async () => {
  const key = `test-allow-${Math.random()}`;
  for (let i = 0; i < RATE_LIMIT.maxRequests; i += 1) {
    const res = await checkRateLimit(key);
    assert.equal(res.allowed, true, `request ${i + 1} should be allowed`);
  }
  const denied = await checkRateLimit(key);
  assert.equal(denied.allowed, false);
  assert.equal(denied.remaining, 0);
});

test("separate keys have independent budgets", async () => {
  const a = `test-a-${Math.random()}`;
  const b = `test-b-${Math.random()}`;
  for (let i = 0; i < RATE_LIMIT.maxRequests; i += 1) await checkRateLimit(a);
  assert.equal((await checkRateLimit(a)).allowed, false);
  assert.equal((await checkRateLimit(b)).allowed, true);
});

test("fails open when the distributed store is unreachable", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("redis down");
  };
  try {
    const res = await checkRateLimit(`test-failopen-${Math.random()}`, {
      url: "https://example.invalid",
      token: "x",
    });
    assert.equal(res.allowed, true);
  } finally {
    globalThis.fetch = original;
  }
});

test("a hung distributed store is bounded by a timeout instead of stalling the request", async () => {
  // A Redis that accepts the connection and never answers must not hold the
  // request: `checkRateLimit` only catches thrown errors, so the Upstash fetch
  // needs an abort signal to reject (#139).
  const parsed = runInFreshProcess(
    { UPSTASH_TIMEOUT_MS: "50" },
    `let signalSeen = false;
     // AbortSignal.timeout uses an unref'd timer, so keep the process alive while
     // the deadline is pending or Node exits before it can fire.
     const keepAlive = setTimeout(() => {}, 3000);
     globalThis.fetch = (url, options) => {
       signalSeen = Boolean(options?.signal);
       return new Promise((resolve, reject) => {
         options.signal.addEventListener("abort", () => reject(options.signal.reason));
       });
     };
     const { checkRateLimit } = await import("./lib/rateLimit.js");
     const started = Date.now();
     const res = await checkRateLimit("hung", { url: "https://example.invalid", token: "x" });
     clearTimeout(keepAlive);
     console.log(JSON.stringify({ allowed: res.allowed, signalSeen, elapsed: Date.now() - started }));`,
  );
  assert.equal(parsed.signalSeen, true, "the Upstash fetch must carry an abort signal");
  assert.equal(parsed.allowed, true, "a hung store still fails open");
  assert.ok(parsed.elapsed < 5000, `should resolve near the 50ms timeout, took ${parsed.elapsed}ms`);
});

test("stale buckets are evicted so the in-memory map cannot grow without bound", async () => {
  // Far-future timestamps so every bucket left by other tests is already stale.
  const t0 = 2_000_000_000_000_000;
  // A fresh key in a fresh window triggers a sweep, then is itself stored.
  await checkRateLimit(`evict-a-${Math.random()}`, { now: t0 });
  assert.equal(bucketCount(), 1, "the sweep cleared every earlier window");

  // One window later: the sweep runs and the previous window's bucket is gone.
  await checkRateLimit(`evict-b-${Math.random()}`, {
    now: t0 + RATE_LIMIT.windowSeconds * 1000,
  });
  assert.equal(bucketCount(), 1, "only the new window's bucket should remain");
});

test("clientKeyFromHeaders uses the trusted right-most hop, not the client-supplied left-most", () => {
  // "client, proxy" — the left entry is whatever the caller sent, so the key
  // must come from the right-most (proxy-appended) entry.
  const headers = new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" });
  assert.equal(clientKeyFromHeaders(headers), "10.0.0.1");
});

test("a spoofed x-forwarded-for cannot mint a fresh rate-limit bucket", () => {
  // Same real client, different forged left-most entry each request: the derived
  // key must be identical, otherwise the limiter is trivially bypassed (#33).
  const key = () =>
    clientKeyFromHeaders(
      new Headers({
        "x-forwarded-for": `${Math.random()}-spoofed, 198.51.100.9`,
      }),
    );
  assert.equal(key(), "198.51.100.9");
  assert.equal(key(), "198.51.100.9");
});

test("clientKeyFromHeaders prefers the platform-set x-real-ip over forwarded", () => {
  // x-real-ip is only trusted where the platform sets it (Vercel).
  process.env.VERCEL = "1";
  try {
    const headers = new Headers({
      "x-forwarded-for": "1.2.3.4, 5.6.7.8",
      "x-real-ip": "198.51.100.9",
    });
    assert.equal(clientKeyFromHeaders(headers), "198.51.100.9");
  } finally {
    delete process.env.VERCEL;
  }
});

test("a client-supplied x-real-ip is not trusted off Vercel (#65)", () => {
  // Same bypass as #33, different header: on a host that does not set x-real-ip,
  // a forged value must not mint a fresh rate-limit bucket.
  delete process.env.VERCEL;
  const key = () =>
    clientKeyFromHeaders(
      new Headers({
        "x-real-ip": `${Math.random()}-spoofed`,
        "x-forwarded-for": "203.0.113.7, 10.0.0.1",
      }),
    );
  assert.equal(key(), "10.0.0.1");
  assert.equal(key(), "10.0.0.1");

  // With no forwarded chain either, it falls through to "unknown", not the header.
  assert.equal(clientKeyFromHeaders(new Headers({ "x-real-ip": "9.9.9.9" })), "unknown");
});

test("clientKeyFromHeaders handles a single forwarded value and blank entries", () => {
  assert.equal(
    clientKeyFromHeaders(new Headers({ "x-forwarded-for": "203.0.113.7" })),
    "203.0.113.7",
  );
  assert.equal(
    clientKeyFromHeaders(new Headers({ "x-forwarded-for": " 203.0.113.7 , " })),
    "203.0.113.7",
  );
});

test("clientKeyFromHeaders falls back to x-real-ip then unknown", () => {
  process.env.VERCEL = "1";
  try {
    assert.equal(
      clientKeyFromHeaders(new Headers({ "x-real-ip": "198.51.100.9" })),
      "198.51.100.9",
    );
  } finally {
    delete process.env.VERCEL;
  }
  assert.equal(clientKeyFromHeaders(new Headers()), "unknown");
});

test("a non-numeric TRUSTED_PROXY_HOPS degrades to the default instead of collapsing every client into one bucket", () => {
  // Two different clients must not share a key when the value is garbage (#62).
  const parsed = runInFreshProcess(
    { TRUSTED_PROXY_HOPS: "abc" },
    `import { clientKeyFromHeaders } from "./lib/rateLimit.js";
     const key = (ip) =>
       clientKeyFromHeaders(new Headers({ "x-forwarded-for": ip }));
     console.log(JSON.stringify({ a: key("1.1.1.1"), b: key("9.9.9.9") }));`,
  );
  assert.notEqual(parsed.a, undefined);
  assert.notEqual(parsed.a, parsed.b, "distinct clients must not share a bucket");
});

test("a chain shorter than TRUSTED_PROXY_HOPS is not keyed on the spoofable left-most entry", () => {
  // A hop count larger than the chain would, under the old Math.max(0, ...) index,
  // select the client-supplied left-most entry and re-open spoofing (#33, #62).
  // Such a request did not arrive through the expected proxies, so key it
  // "unknown" instead of trusting any value in the header.
  const parsed = runInFreshProcess(
    { TRUSTED_PROXY_HOPS: "3" },
    `import { clientKeyFromHeaders } from "./lib/rateLimit.js";
     console.log(JSON.stringify({
       tooShort: clientKeyFromHeaders(new Headers({ "x-forwarded-for": "1.1.1.1, 10.0.0.1" })),
       exact: clientKeyFromHeaders(new Headers({ "x-forwarded-for": "1.1.1.1, 10.0.0.1, 10.0.0.2" })),
     }));`,
  );
  assert.equal(parsed.tooShort, "unknown");
  // With three trusted hops the client is the third entry from the end.
  assert.equal(parsed.exact, "1.1.1.1");
});

test("a failing distributed store logs one warning instead of degrading silently", () => {
  // The in-memory fallback is not real protection on serverless, so a silent
  // fallback lets production believe it is rate limited when it is not (#18).
  const parsed = runInFreshProcess(
    {},
    `const warnings = [];
     console.warn = (message) => warnings.push(String(message));
     globalThis.fetch = async () => { throw new Error("redis down"); };
     const { checkRateLimit } = await import("./lib/rateLimit.js");
     const first = await checkRateLimit("k1", { url: "https://example.invalid", token: "x" });
     const second = await checkRateLimit("k2", { url: "https://example.invalid", token: "x" });
     console.log(JSON.stringify({ warnings, allowed: first.allowed && second.allowed }));`,
  );
  assert.equal(parsed.allowed, true, "still fails open");
  assert.equal(parsed.warnings.length, 1, "warn once, not on every request");
  assert.match(parsed.warnings[0], /in-memory/);
  assert.match(parsed.warnings[0], /Upstash request failed/);
});

test("a trailing slash on the Upstash URL does not produce a double-slashed endpoint", () => {
  const parsed = runInFreshProcess(
    {},
    `const urls = [];
     globalThis.fetch = async (url) => {
       urls.push(String(url));
       return { ok: true, json: async () => [{ result: 1 }] };
     };
     const { checkRateLimit } = await import("./lib/rateLimit.js");
     await checkRateLimit("k", { url: "https://example.upstash.io/", token: "x" });
     await checkRateLimit("k", { url: "https://example.upstash.io///", token: "x" });
     console.log(JSON.stringify({ urls }));`,
  );
  assert.deepEqual(parsed.urls, [
    "https://example.upstash.io/pipeline",
    "https://example.upstash.io/pipeline",
  ]);
});

test("the default single trusted hop still keys on the right-most forwarded entry", () => {
  // Guards against the fix changing the documented default behaviour: with one
  // trusted proxy the right-most entry is the client.
  const parsed = runInFreshProcess(
    {},
    `import { clientKeyFromHeaders } from "./lib/rateLimit.js";
     console.log(JSON.stringify({
       key: clientKeyFromHeaders(new Headers({ "x-forwarded-for": "1.1.1.1, 10.0.0.1" })),
     }));`,
  );
  assert.equal(parsed.key, "10.0.0.1");
});
