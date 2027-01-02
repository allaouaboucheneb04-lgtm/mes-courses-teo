-- New append-only table only; never updates or deletes GPS points.
CREATE TABLE IF NOT EXISTS gps_adjustments (
  id TEXT PRIMARY KEY, day TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('auto','work','personal')),
  km REAL CHECK(km>=0 AND km<=2000),
  moving_min INTEGER CHECK(moving_min>=0 AND moving_min<=1500),
  stopped_min INTEGER CHECK(stopped_min>=0 AND stopped_min<=1500),
  note TEXT NOT NULL, updated_at INTEGER NOT NULL,
  excluded_json TEXT NOT NULL DEFAULT '[]', work_start TEXT, work_end TEXT
);
-- For existing databases, apply once to preserve every adjustment revision.
-- ALTER TABLE gps_adjustments ADD COLUMN work_start TEXT;
-- ALTER TABLE gps_adjustments ADD COLUMN work_end TEXT;
CREATE TABLE IF NOT EXISTS gps_home_config (
 id INTEGER PRIMARY KEY CHECK(id=1),
 lat REAL NOT NULL CHECK(lat BETWEEN -90 AND 90),
 lon REAL NOT NULL CHECK(lon BETWEEN -180 AND 180)
);
-- Coordinates are configured only in the private D1 account, never in this repository.
