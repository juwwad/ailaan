import { unstable_cache } from "next/cache";
import { handleFloodStatusRequest } from "@/lib/floodStatusHandler";
import { positiveIntEnv } from "@/lib/env";
import { createLiveFetcher, createResolveStatus } from "@/lib/liveStatusResolver";

// Both values feed the live fetch directly: a non-numeric timeout makes
// AbortSignal.timeout throw (live data silently degrades to simulated), so
// invalid input falls back to the documented default rather than poisoning it.
const CACHE_SECONDS = positiveIntEnv(process.env.FLOOD_CACHE_SECONDS, 300, "FLOOD_CACHE_SECONDS");
const UPSTREAM_TIMEOUT_MS = positiveIntEnv(
  process.env.UPSTREAM_TIMEOUT_MS,
  10000,
  "UPSTREAM_TIMEOUT_MS",
);

// How long a district backs off upstream after a failed live fetch (#137). A
// Google outage would otherwise make every request retry upstream, each paying
// the full timeout, and burn quota when recovery matters most. Kept short so a
// recovered upstream is picked up within one window.
const FAILURE_CACHE_MS =
  positiveIntEnv(process.env.FLOOD_FAILURE_CACHE_SECONDS, 30, "FLOOD_FAILURE_CACHE_SECONDS") *
  1000;

// Only successful live results are cached. If Google has no data the fetcher
// throws so the (simulated) fallback is generated per request instead of being
// frozen into the cache for the whole revalidate window.
//
// The backoff bookkeeping lives inside the cached function: `unstable_cache`
// serves a stale entry while revalidating in the background and swallows a failed
// revalidation, so a failure recorded only in the request path never fired for a
// district that already had a cached reading (#157).
const cachedLiveStatus = unstable_cache(
  createLiveFetcher({ timeoutMs: UPSTREAM_TIMEOUT_MS, windowMs: FAILURE_CACHE_MS }),
  ["flood-status-live"],
  { revalidate: CACHE_SECONDS, tags: ["flood-status"] },
);

const resolveStatus = createResolveStatus({
  getCachedLive: cachedLiveStatus,
  windowMs: FAILURE_CACHE_MS,
});

export async function POST(req) {
  return handleFloodStatusRequest({ req, fetchStatus: resolveStatus });
}
