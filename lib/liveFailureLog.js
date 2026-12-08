// Record that live flood data was unavailable, without ever logging the API key
// or the upstream payload. Logged once per (district, category) per process so a
// sustained Google outage does not flood the log on every request, while a change
// in failure mode (e.g. missing key -> upstream error) is still reported.
//
// This is the operator's only server-side signal that a deploy is serving
// simulated data; the per-response `source`/`simulated` fields keep the UI honest
// but are invisible in server logs (#136).
const logged = new Set();

export function logLiveFailure(district, category) {
  const key = `${category}:${district}`;
  if (logged.has(key)) return;
  logged.add(key);
  console.warn(
    `[flood-status] live data unavailable: district=${district} category=${category}`,
  );
}

// Test-only: forget what has been logged so each test starts clean.
export function resetLiveFailureLog() {
  logged.clear();
}
