// Persistence for observations behind one interface (#180).
//
// Callers pass a full observation (see lib/observation.js) and never see SQL.
// `put` is idempotent by `id`, so re-ingesting the same poll adds nothing.
// Nothing here opens a connection at import time: the memory store is what
// tests and local runs use, and the Postgres store stays inert until a caller
// supplies a query executor.

const SELECT_COLUMNS =
  "id, district, source, station_id, severity, risk, issued_at, fetched_at, " +
  "forecast_trend, has_inundation_map, raw_hash";

const INSERT_SQL =
  "INSERT INTO observations (id, district, source, station_id, severity, risk, " +
  "issued_at, fetched_at, forecast_trend, has_inundation_map, raw_hash) " +
  "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) " +
  "ON CONFLICT (id) DO NOTHING";

const LIST_SQL =
  `SELECT ${SELECT_COLUMNS} FROM observations ` +
  "WHERE ($1::text IS NULL OR district = $1) " +
  "AND ($2::timestamptz IS NULL OR COALESCE(issued_at, fetched_at) >= $2) " +
  "ORDER BY COALESCE(issued_at, fetched_at) DESC, fetched_at DESC, id ASC";

const LATEST_SQL = `${LIST_SQL} LIMIT 1`;

// The reading time orders results. `issuedAt` is the source's own clock and
// wins; a reading with no issue time falls back to `fetchedAt` for ordering
// only. Freshness decisions stay in lib/alerts.js, never here.
function readingTimeMs(observation) {
  return Date.parse(observation.issuedAt ?? observation.fetchedAt);
}

function compareNewestFirst(a, b) {
  const byReadingTime = readingTimeMs(b) - readingTimeMs(a);
  if (byReadingTime !== 0) return byReadingTime;
  const byFetchedAt = Date.parse(b.fetchedAt) - Date.parse(a.fetchedAt);
  if (byFetchedAt !== 0) return byFetchedAt;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

// Only the fields the store itself needs are enforced here; the observation
// module owns the full shape. Own properties only, so an inherited `id` or
// `district` cannot smuggle an invalid record past the store.
function assertStorable(observation) {
  if (!observation || typeof observation !== "object") {
    throw new TypeError("observation must be an object");
  }
  const own = (key) => Object.hasOwn(observation, key);

  if (!own("id") || typeof observation.id !== "string" || !observation.id) {
    throw new TypeError("observation.id is required");
  }
  if (
    !own("district") ||
    typeof observation.district !== "string" ||
    !observation.district
  ) {
    throw new TypeError("observation.district is required");
  }
  if (!own("fetchedAt") || Number.isNaN(Date.parse(observation.fetchedAt))) {
    throw new TypeError("observation.fetchedAt must be a valid time");
  }
  if (
    own("issuedAt") &&
    observation.issuedAt !== null &&
    Number.isNaN(Date.parse(observation.issuedAt))
  ) {
    throw new TypeError("observation.issuedAt must be a valid time or null");
  }
}

function matches(observation, { district, since } = {}) {
  if (district !== undefined && observation.district !== district) return false;
  if (since !== undefined && since !== null) {
    const sinceMs = Date.parse(since);
    if (Number.isNaN(sinceMs)) throw new TypeError("since must be a valid time");
    if (readingTimeMs(observation) < sinceMs) return false;
  }
  return true;
}

/** In-memory store for tests and local runs. No network, no credentials. */
export function createMemoryStore({ initial = [] } = {}) {
  const rows = new Map();

  function list({ district, since } = {}) {
    return [...rows.values()]
      .filter((observation) => matches(observation, { district, since }))
      .sort(compareNewestFirst)
      .map((observation) => ({ ...observation }));
  }

  const store = {
    async put(observation) {
      assertStorable(observation);
      if (rows.has(observation.id)) {
        return { inserted: false, observation: { ...rows.get(observation.id) } };
      }
      rows.set(observation.id, { ...observation });
      return { inserted: true, observation: { ...observation } };
    },
    async latestByDistrict(district) {
      const [latest] = list({ district });
      return latest ?? null;
    },
    async list(options = {}) {
      return list(options);
    },
  };

  for (const observation of initial) {
    assertStorable(observation);
    rows.set(observation.id, { ...observation });
  }

  return store;
}

function rowToObservation(row) {
  return {
    id: row.id,
    district: row.district,
    source: row.source,
    stationId: row.station_id ?? null,
    severity: row.severity ?? null,
    risk: row.risk ?? null,
    issuedAt: row.issued_at ? new Date(row.issued_at).toISOString() : null,
    fetchedAt: new Date(row.fetched_at).toISOString(),
    forecastTrend: row.forecast_trend ?? null,
    hasInundationMap: Boolean(row.has_inundation_map),
    rawHash: row.raw_hash ?? null,
  };
}

/**
 * Postgres-backed store. Constructing it connects to nothing; it runs the
 * committed SQL in db/observations.sql through the `query` executor a human
 * wires up (see docs/adr/0002-observation-store.md). Without one it fails
 * loudly on first use instead of pretending to persist.
 */
export function createPostgresStore({ query } = {}) {
  if (query !== undefined && typeof query !== "function") {
    throw new TypeError("query must be a function");
  }

  async function exec(text, params) {
    if (typeof query !== "function") {
      throw new TypeError(
        "Postgres observation store has no query executor: apply db/observations.sql " +
          "and pass a query(text, params) function from a driver such as pg",
      );
    }
    return query(text, params);
  }

  return {
    async put(observation) {
      assertStorable(observation);
      const result = await exec(INSERT_SQL, [
        observation.id,
        observation.district,
        observation.source ?? null,
        observation.stationId ?? null,
        observation.severity ?? null,
        observation.risk ?? null,
        observation.issuedAt ?? null,
        observation.fetchedAt,
        observation.forecastTrend ?? null,
        Boolean(observation.hasInundationMap),
        observation.rawHash ?? null,
      ]);
      return { inserted: result.rowCount > 0, observation: { ...observation } };
    },
    async latestByDistrict(district) {
      const result = await exec(LATEST_SQL, [district, null]);
      const [row] = result.rows ?? [];
      return row ? rowToObservation(row) : null;
    },
    async list({ district = null, since = null } = {}) {
      const result = await exec(LIST_SQL, [district, since]);
      return (result.rows ?? []).map(rowToObservation);
    },
  };
}

/**
 * Pick the store for this environment. Postgres only when `DATABASE_URL` is
 * set; otherwise memory, so a missing database degrades to no persistence
 * rather than an outage.
 *
 * Human gate: provide `DATABASE_URL` and a driver-backed `query` executor
 * (see docs/adr/0002-observation-store.md). Never hardcode credentials.
 */
export function createObservationStore({ env = process.env, query } = {}) {
  if (env?.DATABASE_URL) return createPostgresStore({ query });
  return createMemoryStore();
}
