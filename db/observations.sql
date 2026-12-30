-- Observations store schema (#180). Committed, not applied: a human applies it
-- to a real database (Neon/Supabase) once credentials exist.
--
-- One row per observation. `id` is the dedupe key from lib/observation.js, so
-- re-ingesting the same reading is a no-op.

CREATE TABLE IF NOT EXISTS observations (
  id                text PRIMARY KEY,
  district          text NOT NULL,
  source            text NOT NULL,
  station_id        text,
  severity          text,
  risk              text CHECK (risk IS NULL OR risk IN ('high', 'medium', 'low')),
  issued_at         timestamptz,
  fetched_at        timestamptz NOT NULL,
  forecast_trend    text,
  has_inundation_map boolean NOT NULL DEFAULT false,
  raw_hash          text,
  recorded_at       timestamptz NOT NULL DEFAULT now()
);

-- Latest-by-district reads and the per-district history filter.
CREATE INDEX IF NOT EXISTS observations_district_reading_time_idx
  ON observations (district, COALESCE(issued_at, fetched_at) DESC);
