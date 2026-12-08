import { unstable_cache } from "next/cache";
import { fetchLiveFloodStatus, simulatedStatus } from "@/lib/floodStatus";
import { handleFloodStatusRequest } from "@/lib/floodStatusHandler";
import { positiveIntEnv } from "@/lib/env";
import { logLiveFailure } from "@/lib/liveFailureLog";

// Both values feed the live fetch directly: a non-numeric timeout makes
// AbortSignal.timeout throw (live data silently degrades to simulated), so
// invalid input falls back to the documented default rather than poisoning it.
const CACHE_SECONDS = positiveIntEnv(process.env.FLOOD_CACHE_SECONDS, 300, "FLOOD_CACHE_SECONDS");
const UPSTREAM_TIMEOUT_MS = positiveIntEnv(
  process.env.UPSTREAM_TIMEOUT_MS,
  10000,
  "UPSTREAM_TIMEOUT_MS",
);

// Only successful live results are cached. If Google has no data we throw so the
// (simulated) fallback is generated per request and recovery is immediate
// instead of being frozen into the cache for the whole revalidate window.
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
  try {
    return await cachedLiveStatus(district);
  } catch (error) {
    // Upstream unavailable / no data — degrade to clearly-labeled simulated data,
    // and record the failure so an operator can see it in the logs (#136).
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
