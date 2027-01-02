-- New append-only table only; never updates or deletes GPS points.
CREATE TABLE IF NOT EXISTS gps_adjustments (
  id TEXT PRIMARY KEY, day TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('auto','work','personal')),
  km REAL CHECK(km>=0 AND km<=2000),
  moving_min INTEGER CHECK(moving_min>=0 AND moving_min<=1500),
  stopped_min INTEGER CHECK(stopped_min>=0 AND stopped_min<=1500),
  note TEXT NOT NULL, updated_at INTEGER NOT NULL,
  excluded_json TEXT NOT NULL DEFAULT '[]'
);
