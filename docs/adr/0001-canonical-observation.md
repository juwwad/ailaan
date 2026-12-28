# ADR 0001 — Canonical observation model

**Status:** accepted (Phase 0)
**Context:** the route normalised a reading and returned it, storing nothing.
Provenance and freshness lived only in the response body and were lost on the
next request.

## Decision
Every source normalises into one `Observation` (`lib/observation.js`):

- `id` — stable hash of `source | district | stationId | issuedAt | rawHash`,
  used as the dedupe key.
- `district`, `source` — required.
- `stationId`, `severity`, `forecastTrend`, `hasInundationMap` — optional.
- `issuedAt` — when the source says the reading applies (may be null).
- `fetchedAt` — when we fetched it (required). This is our freshness clock.
- `rawHash` — SHA-256 of the raw payload, key-order independent, so the same
  reading hashes the same however it is serialised.
- `risk` — derived from `severity` (`high` | `medium` | `low` | `null`).

## Invariants
- An unrecognised severity yields `risk: null`, never `low`. "We don't know" is
  never an all-clear.
- Validation reads own properties only; inherited fields do not satisfy a
  requirement.
- The model holds no thresholds and no network access, so it stays testable and
  cannot invent a warning.

## Consequences
- Assessment and storage can rely on one shape and one freshness clock.
- Risk is never accepted from a caller unless it is an approved value (e.g. a
  PDMA bulletin); otherwise it is derived, not guessed.
- Thresholds and the ruleset are deliberately out of scope here (Phase 1).
