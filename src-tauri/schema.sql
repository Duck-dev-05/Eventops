-- EventOps local database (SQLite). Created on first launch by src-tauri/src/db.rs.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS events (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  date        TEXT NOT NULL,              -- yyyy-mm-dd
  time        TEXT NOT NULL,              -- hh:mm
  venue       TEXT NOT NULL,
  city        TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('live','upcoming','draft','completed')),
  attendees   INTEGER NOT NULL DEFAULT 0,
  capacity    INTEGER NOT NULL DEFAULT 0,
  owner       TEXT NOT NULL,
  tasks_done  INTEGER NOT NULL DEFAULT 0,
  tasks_total INTEGER NOT NULL DEFAULT 0
);

-- Person directory shared by all events. `role` holds the person's job title.
-- Event-specific roles, departments and shifts live in event_crew and related tables.

CREATE TABLE IF NOT EXISTS tasks (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  event_id      TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  due           TEXT NOT NULL,
  priority      TEXT NOT NULL CHECK (priority IN ('high','medium','low')),
  assignee      TEXT NOT NULL,              -- initials cache of the assigned member, '' when unassigned
  done          INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0,1)),
  member_id     TEXT REFERENCES team_members(id) ON DELETE SET NULL,
  department_id TEXT REFERENCES team_departments(id) ON DELETE SET NULL,
  progress      TEXT NOT NULL DEFAULT 'todo' CHECK (progress IN ('todo','in_progress','done')),
  description   TEXT NOT NULL DEFAULT '',
  blocked       INTEGER NOT NULL DEFAULT 0 CHECK (blocked IN (0,1))
);

CREATE TABLE IF NOT EXISTS team_members (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  role         TEXT NOT NULL,
  events_count INTEGER NOT NULL DEFAULT 0,
  presence     TEXT NOT NULL CHECK (presence IN ('online','away','offline')),
  email        TEXT NOT NULL DEFAULT '',
  phone        TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS team_departments (
  id             TEXT PRIMARY KEY,
  event_id       TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  coordinator_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
  position       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS team_roles (
  id               TEXT PRIMARY KEY,
  event_id         TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  responsibilities TEXT NOT NULL DEFAULT ''
);

-- One row per person working an event. Department is optional; shifts are 'yyyy-mm-ddThh:mm' or ''.
CREATE TABLE IF NOT EXISTS event_crew (
  event_id      TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  member_id     TEXT NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  department_id TEXT REFERENCES team_departments(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('confirmed','invited','unavailable')),
  shift_start   TEXT NOT NULL DEFAULT '',
  shift_end     TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (event_id, member_id)
);

CREATE TABLE IF NOT EXISTS event_crew_roles (
  event_id  TEXT NOT NULL,
  member_id TEXT NOT NULL,
  role_id   TEXT NOT NULL REFERENCES team_roles(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, member_id, role_id),
  FOREIGN KEY (event_id, member_id) REFERENCES event_crew(event_id, member_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS activity (
  id         TEXT PRIMARY KEY,
  event_id   TEXT REFERENCES events(id) ON DELETE CASCADE,
  actor      TEXT NOT NULL,
  action     TEXT NOT NULL,
  target     TEXT NOT NULL,
  time_label TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS event_schedule (
  id            TEXT PRIMARY KEY,
  event_id      TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  start_time    TEXT NOT NULL,
  duration      INTEGER NOT NULL DEFAULT 0,
  member_id     TEXT REFERENCES team_members(id) ON DELETE SET NULL,
  department_id TEXT REFERENCES team_departments(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','ready','blocked')),
  notes         TEXT NOT NULL DEFAULT '',
  position      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS cues (
  id       TEXT PRIMARY KEY,
  position INTEGER NOT NULL,
  cue      TEXT NOT NULL,
  segment  TEXT NOT NULL,
  duration TEXT NOT NULL,
  status   TEXT NOT NULL CHECK (status IN ('done','next','queued')),
  owner    TEXT NOT NULL,
  media_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS media_assets (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('video','image','audio','document')),
  size        TEXT NOT NULL,
  event_name  TEXT NOT NULL,
  folder_path TEXT NOT NULL DEFAULT '',
  uploader    TEXT NOT NULL,
  updated_label TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('ready','processing','missing','unsupported'))
);

CREATE TABLE IF NOT EXISTS zones (
  id         TEXT PRIMARY KEY,
  zone       TEXT NOT NULL,
  checked_in INTEGER NOT NULL DEFAULT 0,
  capacity   INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL CHECK (status IN ('open','queued','closed'))
);

CREATE TABLE IF NOT EXISTS incidents (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  severity     TEXT NOT NULL CHECK (severity IN ('critical','high','medium','low')),
  status       TEXT NOT NULL CHECK (status IN ('open','investigating','resolved')),
  event_name   TEXT NOT NULL,
  reported_by  TEXT NOT NULL,
  time_label   TEXT NOT NULL,
  event_id     TEXT REFERENCES events(id) ON DELETE SET NULL,
  description  TEXT NOT NULL DEFAULT '',
  assigned_to  TEXT REFERENCES team_members(id) ON DELETE SET NULL,
  resolution   TEXT NOT NULL DEFAULT '',
  reported_at  TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT '',
  resolved_at  TEXT,
  history      TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS displays (
  id                      TEXT PRIMARY KEY,
  order_no                INTEGER NOT NULL,
  name                    TEXT NOT NULL,
  short_name              TEXT NOT NULL,
  device_key              TEXT NOT NULL,
  connection              TEXT NOT NULL CHECK (connection IN ('connected','disconnected')),
  is_primary              INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0,1)),
  resolution              TEXT NOT NULL,
  refresh                 INTEGER NOT NULL,
  orientation             TEXT NOT NULL CHECK (orientation IN ('landscape','portrait')),
  scale                   INTEGER NOT NULL,
  pos_x                   INTEGER NOT NULL,
  pos_y                   INTEGER NOT NULL,
  pos_w                   INTEGER NOT NULL,
  pos_h                   INTEGER NOT NULL,
  supported_resolutions   TEXT NOT NULL,  -- JSON array
  supported_refresh_rates TEXT NOT NULL,  -- JSON array
  adjustable              INTEGER NOT NULL CHECK (adjustable IN (0,1)),
  note                    TEXT NOT NULL
);

