# ADR 0002 — Observation store behind one interface

**Status:** accepted (Phase 0), Postgres adapter inert pending credentials
**Context:** ADR 0001 gives every reading one shape and one dedupe key, but the
app still forgets each reading as soon as the request ends.

## Decision
`lib/observationStore.js` is the only place that knows how observations are
kept. Callers use one interface:

- `put(observation)` → `{ inserted, observation }`, idempotent by `id`.
- `latestByDistrict(district)` → newest observation for a district, or `null`.
- `list({ district, since })` → newest first, filtered by exact district and by
  reading time (`issuedAt`, falling back to `fetchedAt` for ordering only).

Two implementations sit behind it:

- `createMemoryStore()` — the default for tests and local runs. No network.
- `createPostgresStore({ query })` — runs the committed schema in
  `db/observations.sql`. It connects to nothing when constructed and throws a
  clear error on first use without a `query` executor.
- `createObservationStore({ env })` — Postgres when `DATABASE_URL` is set,
  otherwise memory.

## Invariants
- Nothing opens a database connection at import time; tests and CI never touch
  a database.
- The store enforces only its own needs (`id`, `district`, `fetchedAt`) and
  reads own properties only, like the observation model.
- Ordering is deterministic: reading time, then `fetchedAt`, then `id`.
- Missing `issuedAt` is used for ordering only, never as proof of freshness.

## Human gate
A real database (Neon/Supabase) and its credentials. Until then:

1. `db/observations.sql` is committed but not applied.
2. The Postgres adapter is inert: no driver dependency was added.
3. A human picks a driver (`pg` or similar), opens a pool, and passes
   `query: (text, params) => pool.query(text, params)` to
   `createObservationStore({ env, query })`.

`DATABASE_URL` must be a server-side secret; never prefix it with
`NEXT_PUBLIC_`.

## Consequences
- Ingestion (`lib/ingest.js`) can persist readings without knowing the backend.
- The route is deliberately unchanged in this phase: it still serves live or
  labelled simulated data and does not read from the store yet.
