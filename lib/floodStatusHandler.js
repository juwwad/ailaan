import { isValidDistrict, DISTRICT_KEYS } from "./districts.js";
import { simulatedStatus } from "./floodStatus.js";
import { logLiveFailure } from "./liveFailureLog.js";
import { checkRateLimit, clientKeyFromHeaders } from "./rateLimit.js";

const SECONDS = 1000;

// The only field the handler reads is `district`, so a body far larger than that
// is not a real request. Route Handlers have no built-in body limit and
// `req.json()` buffers the whole body before parsing, so without a cap any
// caller can spend an arbitrary amount of the function's memory and CPU on a
// public endpoint that has to stay up during a flood.
const MAX_BODY_BYTES = 8192;

const BODY_TOO_LARGE = Symbol("body-too-large");

function json(body, status, extraHeaders = {}) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...extraHeaders },
  });
}

/**
 * Read and parse a JSON body, refusing anything above `maxBytes`.
 *
 * A missing `Content-Length` is not a free pass: a chunked body is read here and
 * abandoned the moment it crosses the cap, so the limit cannot be bypassed by
 * omitting the header.
 */
async function readJsonBody(req, maxBytes) {
  const declared = Number(req?.headers?.get?.("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return BODY_TOO_LARGE;

  const stream = req?.body;
  if (stream && typeof stream.getReader === "function") {
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value?.byteLength ?? 0;
        if (total > maxBytes) {
          await reader.cancel();
          return BODY_TOO_LARGE;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock?.();
    }

    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  return req.json();
}

/**
 * Request handling for `POST /api/flood-status`, with no Next.js or cache
 * dependencies so it can be unit-tested directly.
 *
 * `req` is a request-like object exposing `headers` and `json()`.
 * `fetchStatus(districtKey)` resolves the status body and may throw when the
 * upstream is unavailable. `rateLimitKey` defaults to the client IP derived from
 * the request headers.
 */
export async function handleFloodStatusRequest({
  req,
  fetchStatus,
  rateLimitKey,
  now = Date.now(),
  limit,
  maxBodyBytes = MAX_BODY_BYTES,
} = {}) {
  const key = rateLimitKey ?? clientKeyFromHeaders(req?.headers ?? new Headers());
  const rate = limit ?? (await checkRateLimit(key, { now }));

  if (!rate.allowed) {
    return json({ error: "Too many requests. Please try again shortly." }, 429, {
      "Retry-After": String(Math.max(1, Math.ceil((rate.reset - now) / SECONDS))),
    });
  }

  let body;
  try {
    body = await readJsonBody(req, maxBodyBytes);
  } catch {
    return json({ error: "Malformed JSON body" }, 400);
  }

  if (body === BODY_TOO_LARGE) {
    return json({ error: "Request body too large" }, 413);
  }

  const district = body?.district;
  if (!isValidDistrict(district)) {
    return json(
      { error: `Unknown or missing district. Expected one of: ${DISTRICT_KEYS.join(", ")}` },
      400,
    );
  }

  try {
    return json(await fetchStatus(district), 200);
  } catch {
    // Upstream unavailable / no data — degrade to clearly-labeled simulated data.
    // Record it so the fallback is visible in server logs (#136).
    logLiveFailure(district, "handler-error");
    return json(simulatedStatus(district), 200);
  }
}
