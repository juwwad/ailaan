// Ingestion: turn one upstream poll into stored observations.
//
// The store is passed in and only needs `put(observation) => { inserted }`, so
// this module stays independent of any database and can be tested with a tiny
// in-memory fake.

import { fromGoogleStatus } from "./observation.js";

/**
 * Map a raw Google `floodStatuses[]` array to observations.
 *
 * Non-object entries are dropped rather than crashing the poll, and an absent
 * or empty array yields no observations — which the caller must treat as "no
 * reading", never as a false all-clear.
 */
export function ingestGoogleStatuses(floodStatuses, { district, fetchedAt } = {}) {
  if (!Array.isArray(floodStatuses)) return [];
  return floodStatuses
    .filter((status) => status !== null && typeof status === "object")
    .map((status) => fromGoogleStatus(status, { district, fetchedAt }));
}

/**
 * Persist observations, counting inserts against duplicates. Dedupe is the
 * store's job (`put` returns `inserted: false` for an id it already holds), so
 * re-polling the same reading adds nothing.
 */
export async function recordObservations(store, observations = []) {
  let inserted = 0;
  let duplicate = 0;
  for (const observation of observations) {
    const result = await store.put(observation);
    if (result?.inserted) inserted += 1;
    else duplicate += 1;
  }
  return { inserted, duplicate, total: observations.length };
}

/** Ingest and record a Google poll in one call. */
export async function ingestGoogleInto(store, floodStatuses, context = {}) {
  const observations = ingestGoogleStatuses(floodStatuses, context);
  const counts = await recordObservations(store, observations);
  return { observations, ...counts };
}
