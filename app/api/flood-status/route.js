import { unstable_cache } from "next/cache";
import { fetchLiveFloodStatus, simulatedStatus } from "@/lib/floodStatus";
import { handleFloodStatusRequest } from "@/lib/floodStatusHandler";
import { positiveIntEnv } from "@/lib/env";
import { logLiveFailure } from "@/lib/liveFailureLog";
import {
  clearLiveFailure,
  recordLiveFailure,
  shouldAttemptLiveFetch,
} from "@/lib/liveFailureCache";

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

// Only successful live results are cached. If Google has no data we throw so the
// (simulated) fallback is generated per request instead of being frozen into the
// cache for the whole revalidate window; a failed district then backs off for
// FAILURE_CACHE_MS so recovery is picked up within one short window (#137).
const cachedLiveStatus = unstable_cache(
  async (district) => {
    const normalized = await fetchLiveFloodStatus(district, {
      apiKey: process.env.GOOGLE_FLOOD_API_KEY,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!normalized) throw new Error("No live flood status for area");
    return { district, ...normalized };
  },
  ["flood-status-live"],
  { revalidate: CACHE_SECONDS, tags: ["flood-status"] },
);

const NO_DATA_MESSAGE = "No live flood status for area";

async function resolveStatus(district) {
  if (!process.env.GOOGLE_FLOOD_API_KEY) {
    logLiveFailure(district, "unconfigured");
    return simulatedStatus(district);
  }
  // While a district is backing off after a recent failure, skip upstream
  // entirely and serve the labelled simulated fallback (#137).
  if (!shouldAttemptLiveFetch(district, Date.now(), FAILURE_CACHE_MS)) {
    return simulatedStatus(district);
  }
  try {
    const status = await cachedLiveStatus(district);
    clearLiveFailure(district);
    return status;
  } catch (error) {
    // Upstream unavailable / no data — degrade to clearly-labeled simulated data,
    // record the failure so an operator can see it in the logs (#136), and back
    // off this district for one window so an outage does not amplify load (#137).
    recordLiveFailure(district);
    logLiveFailure(
      district,
      error?.message === NO_DATA_MESSAGE ? "no-data" : "upstream-error",
    );
    return simulatedStatus(district);
  }
}

export async function POST(req) {
  return handleFloodStatusRequest({ req, fetchStatus: resolveStatus });
}
