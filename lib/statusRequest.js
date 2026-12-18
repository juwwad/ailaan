// Bound the demo card's request to /api/flood-status.
//
// `fetch` has no default timeout, so a connection that opens and then stalls
// never settles: the card stays on "Reading the river…" with the play button
// disabled and no retry, which is a dead end for a non-literate user who can
// only use the audio path (#163). Aborting turns that stall into the existing
// honest "unavailable" state, which speaks the outage notice and offers a retry.
export const STATUS_REQUEST_TIMEOUT_MS = 15000;

/**
 * Abort signal for the status request. Returns undefined where
 * `AbortSignal.timeout` is unavailable (older Android WebViews), so those
 * browsers keep today's behaviour instead of throwing and losing the request.
 */
export function statusRequestSignal(ms = STATUS_REQUEST_TIMEOUT_MS) {
  if (
    typeof AbortSignal === "undefined" ||
    typeof AbortSignal.timeout !== "function"
  ) {
    return undefined;
  }
  return AbortSignal.timeout(ms);
}
