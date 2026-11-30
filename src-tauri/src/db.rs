//! Local SQLite database for EventOps.
//!
//! Debug builds keep the file in `<project>/data/eventops.db` so it is visible in the project.
//! Release builds use the OS app-data folder.

use base64::{Engine as _, engine::general_purpose::STANDARD};
use rusqlite::{Connection, backup::Backup, params, types::ValueRef};
use serde::Deserialize;
use serde_json::{Map, Value};
use std::{fs, path::PathBuf, sync::Mutex, time::Duration};
use tauri::{AppHandle, Manager, State};

const SCHEMA: &str = include_str!("../schema.sql");
const BACKUP_SCHEMA_VERSION: u32 = 1;
const TABLES: [&str; 14] = [
    "events",
    "tasks",
    "team_members",
    "team_departments",
    "team_roles",
    "event_crew",
    "event_crew_roles",
    "activity",
    "event_schedule",
    "cues",
    "media_assets",
    "zones",
    "incidents",
    "displays",
];

pub struct Db(pub Mutex<Connection>, PathBuf);

struct TemporaryDatabase(PathBuf);

impl Drop for TemporaryDatabase {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

struct StagedBackup {
    connection: Option<Connection>,
    _temp: TemporaryDatabase,
}

impl Drop for StagedBackup {
    fn drop(&mut self) {
        let _ = self.connection.take();
    }
}

fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = if cfg!(debug_assertions) {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("data")
    } else {
        app.path().app_data_dir().map_err(|e| e.to_string())?
    };
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("eventops.db"))
}

/// Opens (or creates) the database and applies the schema.
pub fn open(app: &AppHandle) -> Result<Db, String> {
    let path = db_path(app)?;
    let conn = Connection::open(&path).map_err(|e| e.to_string())?;
    conn.execute_batch(SCHEMA).map_err(|e| e.to_string())?;
    migrate(&conn)?;
    Ok(Db(Mutex::new(conn), path))
}

/// Adds columns introduced after a database was first created. Fresh databases already have them.
fn migrate(conn: &Connection) -> Result<(), String> {
    ensure_column(conn, "team_members", "email", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "team_members", "phone", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(
        conn,
        "tasks",
        "member_id",
        "TEXT REFERENCES team_members(id) ON DELETE SET NULL",
    )?;
    ensure_column(
        conn,
        "tasks",
        "department_id",
        "TEXT REFERENCES team_departments(id) ON DELETE SET NULL",
    )?;
    ensure_column(conn, "tasks", "description", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(
        conn,
        "tasks",
        "blocked",
        "INTEGER NOT NULL DEFAULT 0 CHECK (blocked IN (0,1))",
    )?;
    ensure_column(
        conn,
        "activity",
        "event_id",
        "TEXT REFERENCES events(id) ON DELETE CASCADE",
    )?;
    ensure_column(
        conn,
        "cues",
        "media_asset_id",
        "TEXT REFERENCES media_assets(id) ON DELETE SET NULL",
    )?;
    ensure_column(
        conn,
        "media_assets",
        "folder_path",
        "TEXT NOT NULL DEFAULT ''",
    )?;
    ensure_column(
        conn,
        "incidents",
        "event_id",
        "TEXT REFERENCES events(id) ON DELETE SET NULL",
    )?;
    ensure_column(conn, "incidents", "description", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(
        conn,
        "incidents",
        "assigned_to",
        "TEXT REFERENCES team_members(id) ON DELETE SET NULL",
    )?;
    ensure_column(conn, "incidents", "resolution", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "incidents", "reported_at", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "incidents", "created_at", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "incidents", "updated_at", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "incidents", "resolved_at", "TEXT")?;
    ensure_column(conn, "incidents", "history", "TEXT NOT NULL DEFAULT '[]'")?;
    conn.execute_batch(
        "UPDATE incidents SET reported_at = time_label WHERE reported_at = '';
         UPDATE incidents SET created_at = reported_at WHERE created_at = '';
         UPDATE incidents SET updated_at = reported_at WHERE updated_at = '';",
    )
    .map_err(|e| e.to_string())?;
    ensure_column(
        conn,
        "tasks",
        "progress",
        "TEXT NOT NULL DEFAULT 'todo' CHECK (progress IN ('todo','in_progress','done'))",
    )?;
    // `done` stays the source of truth for completion; keep `progress` consistent with it.
    conn.execute(
        "UPDATE tasks SET progress = 'done' WHERE done = 1 AND progress <> 'done'",
        [],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn ensure_column(
    conn: &Connection,
    table: &str,
    column: &str,
    definition: &str,
) -> Result<(), String> {
    let names: Vec<String> = conn
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|e| e.to_string())?
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| e.to_string())?
        .collect::<Result<_, _>>()
        .map_err(|e| e.to_string())?;
    if !names.iter().any(|n| n == column) {
        conn.execute_batch(&format!(
            "ALTER TABLE {table} ADD COLUMN {column} {definition};"
        ))
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn to_json(v: ValueRef) -> Value {
    match v {
        ValueRef::Null | ValueRef::Blob(_) => Value::Null,
        ValueRef::Integer(i) => Value::from(i),
        ValueRef::Real(f) => Value::from(f),
        ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventInput {
    id: String,
    name: String,
    date: String,
    time: String,
    venue: String,
    city: String,
    status: String,
    attendees: i64,
    capacity: i64,
    owner: String,
    tasks_done: i64,
    tasks_total: i64,
}

#[tauri::command]
pub fn event_save(db: State<'_, Db>, input: EventInput) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO events (id, name, date, time, venue, city, status, attendees, capacity, owner, tasks_done, tasks_total)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, date = excluded.date, time = excluded.time,
           venue = excluded.venue, city = excluded.city, status = excluded.status, attendees = excluded.attendees,
           capacity = excluded.capacity, owner = excluded.owner, tasks_done = excluded.tasks_done, tasks_total = excluded.tasks_total",
        params![
            input.id, input.name, input.date, input.time, input.venue, input.city, input.status,
            input.attendees, input.capacity, input.owner, input.tasks_done, input.tasks_total
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskInput {
    id: String,
    title: String,
    event_id: String,
    due: String,
    priority: String,
    /// Initials of the assigned member, kept for display; '' when unassigned.
    assignee: String,
    progress: String,
    description: Option<String>,
    member_id: Option<String>,
    department_id: Option<String>,
}

#[tauri::command]
pub fn task_save(db: State<'_, Db>, input: TaskInput) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let done = i64::from(input.progress == "done");
    let blocked = i64::from(input.progress == "blocked");
    let progress = if blocked == 1 {
        "todo"
    } else {
        input.progress.as_str()
    };
    conn.execute(
        "INSERT INTO tasks (id, title, event_id, due, priority, assignee, done, member_id, department_id, progress, description, blocked)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, event_id = excluded.event_id, due = excluded.due,
           priority = excluded.priority, assignee = excluded.assignee, done = excluded.done,
           member_id = excluded.member_id, department_id = excluded.department_id, progress = excluded.progress,
           description = excluded.description, blocked = excluded.blocked",
        params![
            input.id, input.title, input.event_id, input.due, input.priority, input.assignee, done,
            input.member_id, input.department_id, progress, input.description.unwrap_or_default(), blocked
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn task_delete(db: State<'_, Db>, id: String) -> Result<(), String> {
    db.0.lock()
        .map_err(|e| e.to_string())?
        .execute("DELETE FROM tasks WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleInput {
    id: String,
    event_id: String,
    name: String,
    start_time: String,
    duration: i64,
    member_id: Option<String>,
    department_id: Option<String>,
    status: String,
    notes: String,
    position: i64,
}

#[tauri::command]
pub fn schedule_save(db: State<'_, Db>, input: ScheduleInput) -> Result<(), String> {
    db.0.lock().map_err(|e| e.to_string())?.execute(
        "INSERT INTO event_schedule (id,event_id,name,start_time,duration,member_id,department_id,status,notes,position)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name,start_time=excluded.start_time,duration=excluded.duration,
           member_id=excluded.member_id,department_id=excluded.department_id,status=excluded.status,notes=excluded.notes,position=excluded.position",
        params![input.id,input.event_id,input.name,input.start_time,input.duration,input.member_id,input.department_id,input.status,input.notes,input.position],
    ).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn cue_status_set(db: State<'_, Db>, id: String, status: String) -> Result<(), String> {
    if !matches!(status.as_str(), "done" | "next" | "queued") {
        return Err("Invalid cue status".to_string());
    }
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE cues SET status = ?1 WHERE id = ?2",
        params![status, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Atomically completes the standby cue and, when present, promotes the queued cue.
fn advance_cue(
    conn: &mut Connection,
    current_id: &str,
    next_id: Option<&str>,
) -> Result<(), String> {
    if next_id == Some(current_id) {
        return Err("The current and next cue must be different".to_string());
    }
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let current_changed = tx
        .execute(
            "UPDATE cues SET status = 'done' WHERE id = ?1 AND status = 'next'",
            [current_id],
        )
        .map_err(|e| e.to_string())?;
    if current_changed != 1 {
        return Err(
            "The standby cue changed or no longer exists. Refresh the rundown before advancing."
                .to_string(),
        );
    }
    if let Some(next_id) = next_id {
        let next_changed = tx
            .execute(
                "UPDATE cues SET status = 'next' WHERE id = ?1 AND status = 'queued'",
                [next_id],
            )
            .map_err(|e| e.to_string())?;
        if next_changed != 1 {
            return Err("The next queued cue changed or no longer exists. Refresh the rundown before advancing.".to_string());
        }
    }
    tx.commit().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cue_advance(
    db: State<'_, Db>,
    current_cue_id: String,
    next_cue_id: Option<String>,
) -> Result<(), String> {
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    advance_cue(&mut conn, &current_cue_id, next_cue_id.as_deref())
}

/// Swaps the start time and stable position of two schedule records in one transaction.
fn swap_schedule_items(
    conn: &mut Connection,
    event_id: &str,
    first_id: &str,
    second_id: &str,
) -> Result<(), String> {
    if first_id == second_id {
        return Err("Choose two different schedule items".to_string());
    }
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let first: (String, i64) = tx
        .query_row(
            "SELECT start_time, position FROM event_schedule WHERE id = ?1 AND event_id = ?2",
            params![first_id, event_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|_| "The first schedule item no longer exists in this event".to_string())?;
    let second: (String, i64) = tx
        .query_row(
            "SELECT start_time, position FROM event_schedule WHERE id = ?1 AND event_id = ?2",
            params![second_id, event_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|_| "The second schedule item no longer exists in this event".to_string())?;
    let first_changed = tx.execute(
        "UPDATE event_schedule SET start_time = ?1, position = ?2 WHERE id = ?3 AND event_id = ?4",
        params![second.0, second.1, first_id, event_id],
    ).map_err(|e| e.to_string())?;
    let second_changed = tx.execute(
        "UPDATE event_schedule SET start_time = ?1, position = ?2 WHERE id = ?3 AND event_id = ?4",
        params![first.0, first.1, second_id, event_id],
    ).map_err(|e| e.to_string())?;
    if first_changed != 1 || second_changed != 1 {
        return Err("The schedule changed while reordering. Refresh and try again.".to_string());
    }
    tx.commit().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn schedule_swap(
    db: State<'_, Db>,
    event_id: String,
    first_id: String,
    second_id: String,
) -> Result<(), String> {
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    swap_schedule_items(&mut conn, &event_id, &first_id, &second_id)
}

#[tauri::command]
pub fn schedule_delete(db: State<'_, Db>, id: String) -> Result<(), String> {
    db.0.lock()
        .map_err(|e| e.to_string())?
        .execute("DELETE FROM event_schedule WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityInput {
    id: String,
    event_id: String,
    actor: String,
    action: String,
    target: String,
    time: String,
}

#[tauri::command]
pub fn activity_log(db: State<'_, Db>, input: ActivityInput) -> Result<(), String> {
    db.0.lock().map_err(|e| e.to_string())?.execute(
        "INSERT INTO activity (id,event_id,actor,action,target,time_label) VALUES (?1,?2,?3,?4,?5,?6)",
        params![input.id,input.event_id,input.actor,input.action,input.target,input.time],
    ).map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CueInput {
    id: String,
    position: i64,
    cue: String,
    segment: String,
    duration: String,
    status: String,
    owner: String,
    media_asset_id: Option<String>,
}

#[tauri::command]
pub fn cue_save(db: State<'_, Db>, input: CueInput) -> Result<(), String> {
    check_value("cue status", &input.status, &["done", "next", "queued"])?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO cues (id, position, cue, segment, duration, status, owner, media_asset_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET position = excluded.position, cue = excluded.cue, segment = excluded.segment,
           duration = excluded.duration, status = excluded.status, owner = excluded.owner, media_asset_id = excluded.media_asset_id",
        params![input.id, input.position, input.cue, input.segment, input.duration, input.status, input.owner, input.media_asset_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoneInput {
    id: String,
    zone: String,
    checked_in: i64,
    capacity: i64,
    status: String,
}

#[tauri::command]
pub fn zone_save(db: State<'_, Db>, input: ZoneInput) -> Result<(), String> {
    check_value("zone status", &input.status, &["open", "queued", "closed"])?;
    if input.checked_in < 0 || input.capacity < 0 {
        return Err("Checked-in and capacity cannot be negative".to_string());
    }
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO zones (id, zone, checked_in, capacity, status) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET zone = excluded.zone, checked_in = excluded.checked_in,
           capacity = excluded.capacity, status = excluded.status",
        params![
            input.id,
            input.zone,
            input.checked_in,
            input.capacity,
            input.status
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IncidentInput {
    id: String,
    title: String,
    severity: String,
    status: String,
    event_name: String,
    reported_by: String,
    time_label: String,
    #[serde(default)]
    event_id: Option<String>,
    #[serde(default)]
    description: String,
    #[serde(default)]
    assigned_to: Option<String>,
    #[serde(default)]
    resolution: String,
    #[serde(default)]
    reported_at: String,
    #[serde(default)]
    created_at: String,
    #[serde(default)]
    updated_at: String,
    #[serde(default)]
    resolved_at: Option<String>,
    #[serde(default)]
    history: Value,
}

#[tauri::command]
pub fn incident_save(db: State<'_, Db>, input: IncidentInput) -> Result<(), String> {
    check_value(
        "incident severity",
        &input.severity,
        &["critical", "high", "medium", "low"],
    )?;
    check_value(
        "incident status",
        &input.status,
        &["open", "investigating", "resolved"],
    )?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let history = input.history.to_string();
    conn.execute(
        "INSERT INTO incidents (id, title, severity, status, event_name, reported_by, time_label, event_id, description, assigned_to, resolution, reported_at, created_at, updated_at, resolved_at, history) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, severity = excluded.severity, status = excluded.status,
           event_name = excluded.event_name, reported_by = excluded.reported_by, time_label = excluded.time_label, event_id = excluded.event_id,
           description = excluded.description, assigned_to = excluded.assigned_to, resolution = excluded.resolution,
           reported_at = excluded.reported_at, created_at = excluded.created_at, updated_at = excluded.updated_at,
           resolved_at = excluded.resolved_at, history = excluded.history",
        params![input.id, input.title, input.severity, input.status, input.event_name, input.reported_by, input.time_label,
            input.event_id, input.description, input.assigned_to, input.resolution, input.reported_at, input.created_at,
            input.updated_at, input.resolved_at, history],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaInput {
    id: String,
    name: String,
    kind: String,
    size: String,
    event_name: String,
    #[serde(default)]
    folder_path: String,
    uploader: String,
    updated_label: String,
    status: String,
}

#[tauri::command]
pub fn media_save(db: State<'_, Db>, input: MediaInput) -> Result<(), String> {
    check_value(
        "media kind",
        &input.kind,
        &["video", "image", "audio", "document"],
    )?;
    check_value(
        "media status",
        &input.status,
        &["ready", "processing", "missing", "unsupported"],
    )?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO media_assets (id, name, kind, size, event_name, folder_path, uploader, updated_label, status) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind, size = excluded.size,
           event_name = excluded.event_name, folder_path = excluded.folder_path, uploader = excluded.uploader, updated_label = excluded.updated_label, status = excluded.status",
        params![input.id, input.name, input.kind, input.size, input.event_name, input.folder_path, input.uploader, input.updated_label, input.status],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn media_delete(db: State<'_, Db>, id: String) -> Result<(), String> {
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE cues SET media_asset_id = NULL WHERE media_asset_id = ?1",
        params![id],
    )
    .map_err(|e| e.to_string())?;
    let deleted = tx
        .execute("DELETE FROM media_assets WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    if deleted != 1 {
        return Err("Media asset not found in the database.".into());
    }
    tx.commit().map_err(|e| e.to_string())
}

fn check_value(label: &str, value: &str, allowed: &[&str]) -> Result<(), String> {
    if allowed.contains(&value) {
        Ok(())
    } else {
        Err(format!("Invalid {label}: {value}"))
    }
}

/// Returns every table as an array of row objects, keyed by table name.
#[tauri::command]
pub fn create_local_backup(db: State<'_, Db>) -> Result<Value, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let mut snapshot = Connection::open_in_memory().map_err(|e| e.to_string())?;
    Backup::new(&conn, &mut snapshot)
        .map_err(|e| e.to_string())?
        .run_to_completion(64, Duration::from_millis(10), None)
        .map_err(|e| e.to_string())?;
    let bytes = snapshot
        .serialize(rusqlite::DatabaseName::Main)
        .map_err(|e| e.to_string())?;
    let bytes: &[u8] = bytes.as_ref();
    if bytes.len() > 512 * 1024 * 1024 {
        return Err("SQLite snapshot exceeds the 512 MB backup safety limit.".into());
    }
    let mut record_counts = Map::new();
    for table in TABLES {
        let count: i64 = snapshot
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .map_err(|e| e.to_string())?;
        record_counts.insert(table.to_string(), Value::from(count));
    }
    Ok(
        serde_json::json!({ "sqliteBase64": STANDARD.encode(bytes), "schemaVersion": BACKUP_SCHEMA_VERSION, "recordCounts": record_counts }),
    )
}

fn stage_and_validate_backup(
    db: &Db,
    sqlite_base64: &str,
    schema_version: u32,
) -> Result<StagedBackup, String> {
    if schema_version != BACKUP_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported EventOps backup database schema {schema_version}. This version supports schema {BACKUP_SCHEMA_VERSION}."
        ));
    }
    let bytes = STANDARD
        .decode(sqlite_base64)
        .map_err(|e| format!("Invalid database backup encoding: {e}"))?;
    if bytes.is_empty() || bytes.len() > 512 * 1024 * 1024 {
        return Err("SQLite backup is empty or exceeds the 512 MB safety limit.".into());
    }
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos();
    let temp_path = db.1.with_extension(format!("restore-{nonce}.db"));
    let temp = TemporaryDatabase(temp_path.clone());
    use std::io::Write;
    let mut staged_file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp_path)
        .map_err(|e| format!("Could not stage backup for validation: {e}"))?;
    staged_file
        .write_all(&bytes)
        .map_err(|e| format!("Could not stage backup for validation: {e}"))?;
    drop(staged_file);
    let backup = Connection::open(&temp_path).map_err(|e| format!("Invalid SQLite backup: {e}"))?;
    let table_count: i64 = backup
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
            [],
            |row| row.get(0),
        )
        .map_err(|e| format!("Backup database could not be checked: {e}"))?;
    if table_count != TABLES.len() as i64 {
        return Err("Backup does not contain the expected EventOps database tables.".into());
    }
    let live = db.0.lock().map_err(|e| e.to_string())?;
    for table in TABLES {
        let exists: i64 = backup
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?1",
                [table],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        if exists != 1 {
            return Err(format!("Backup is missing the {table} table."));
        }
        let columns = |conn: &Connection| -> Result<Vec<String>, String> {
            let mut statement = conn
                .prepare(&format!("PRAGMA table_info(\"{table}\")"))
                .map_err(|e| e.to_string())?;
            let rows = statement
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(|e| e.to_string())?;
            rows.collect::<rusqlite::Result<Vec<_>>>()
                .map_err(|e| e.to_string())
        };
        if columns(&live)? != columns(&backup)? {
            return Err(format!(
                "Backup table {table} does not match this EventOps database schema."
            ));
        }
    }
    drop(live);
    let integrity: String = backup
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    if integrity != "ok" {
        return Err(format!(
            "Backup database integrity check failed: {integrity}"
        ));
    }
    let foreign_key_violation = {
        let mut statement = backup
            .prepare("PRAGMA foreign_key_check")
            .map_err(|e| format!("Backup references could not be checked: {e}"))?;
        let mut rows = statement
            .query([])
            .map_err(|e| format!("Backup references could not be checked: {e}"))?;
        rows.next()
            .map_err(|e| format!("Backup references could not be checked: {e}"))?
            .is_some()
    };
    if foreign_key_violation {
        return Err("Backup has invalid database references.".into());
    }
    Ok(StagedBackup {
        connection: Some(backup),
        _temp: temp,
    })
}

#[tauri::command]
pub fn validate_local_backup(
    db: State<'_, Db>,
    sqlite_base64: String,
    schema_version: u32,
) -> Result<Value, String> {
    let staged = stage_and_validate_backup(&db, &sqlite_base64, schema_version)?;
    let backup = staged
        .connection
        .as_ref()
        .ok_or("Staged database has already been closed")?;
    let mut counts = Map::new();
    for table in TABLES {
        let count: i64 = backup
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .map_err(|e| e.to_string())?;
        counts.insert(table.to_string(), Value::from(count));
    }
    Ok(Value::Object(counts))
}

fn apply_database_backup(live: &mut Connection, backup: &Connection) -> Result<(), String> {
    let tx = live.transaction().map_err(|e| e.to_string())?;
    for table in [
        "event_crew_roles",
        "event_crew",
        "tasks",
        "activity",
        "event_schedule",
        "cues",
        "media_assets",
        "team_roles",
        "team_departments",
        "incidents",
        "zones",
        "displays",
        "team_members",
        "events",
    ] {
        tx.execute(&format!("DELETE FROM {table}"), [])
            .map_err(|e| e.to_string())?;
    }
    let table_names = [
        "events",
        "team_members",
        "team_departments",
        "team_roles",
        "event_crew",
        "event_crew_roles",
        "tasks",
        "activity",
        "event_schedule",
        "media_assets",
        "cues",
        "zones",
        "incidents",
        "displays",
    ];
    for table in table_names {
        let mut stmt = backup
            .prepare(&format!("SELECT * FROM {table}"))
            .map_err(|e| e.to_string())?;
        let columns: Vec<String> = stmt
            .column_names()
            .iter()
            .map(|name| format!("\"{}\"", name.replace('\"', "\"\"")))
            .collect();
        if columns.is_empty() {
            continue;
        }
        let placeholders = (1..=columns.len())
            .map(|i| format!("?{i}"))
            .collect::<Vec<_>>()
            .join(",");
        let sql = format!(
            "INSERT INTO \"{}\" ({}) VALUES ({placeholders})",
            table.replace('\"', "\"\""),
            columns.join(",")
        );
        let count = stmt.column_count();
        let rows = stmt
            .query_map([], |row| {
                (0..count)
                    .map(|i| row.get::<_, rusqlite::types::Value>(i))
                    .collect::<rusqlite::Result<Vec<_>>>()
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            let values = row.map_err(|e| e.to_string())?;
            tx.execute(&sql, rusqlite::params_from_iter(values))
                .map_err(|e| format!("Could not restore {table}: {e}"))?;
        }
    }
    tx.commit().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn restore_local_backup(
    db: State<'_, Db>,
    sqlite_base64: String,
    schema_version: u32,
) -> Result<(), String> {
    let staged = stage_and_validate_backup(&db, &sqlite_base64, schema_version)?;
    let backup = staged
        .connection
        .as_ref()
        .ok_or("Staged database has already been closed")?;
    let mut live = db.0.lock().map_err(|e| e.to_string())?;
    apply_database_backup(&mut live, backup)?;
    live.execute_batch("PRAGMA optimize")
        .map_err(|e| e.to_string())?;
    drop(live);
    let reopened =
        Connection::open(&db.1).map_err(|e| format!("Restored database did not reopen: {e}"))?;
    let restored_integrity: String = reopened
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    if restored_integrity != "ok" {
        return Err(format!(
            "Restored database failed integrity check: {restored_integrity}"
        ));
    }
    Ok(())
}

#[tauri::command]
pub fn db_snapshot(db: State<'_, Db>) -> Result<Value, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let mut out = Map::new();
    for table in TABLES {
        let mut stmt = conn
            .prepare(&format!("SELECT * FROM {table} ORDER BY rowid"))
            .map_err(|e| e.to_string())?;
        let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
        let rows = stmt
            .query_map([], |row| {
                let mut obj = Map::new();
                for (i, name) in names.iter().enumerate() {
                    obj.insert(name.clone(), to_json(row.get_ref(i)?));
                }
                Ok(Value::Object(obj))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<Value>, _>>()
            .map_err(|e| e.to_string())?;
        out.insert(table.to_string(), Value::Array(rows));
    }
    Ok(Value::Object(out))
}

#[cfg(test)]
mod backup_tests {
    use super::{SCHEMA, advance_cue, apply_database_backup, migrate, swap_schedule_items};
    use rusqlite::Connection;

    fn database_with_event(id: &str, name: &str) -> Connection {
        let conn = Connection::open_in_memory().expect("open test database");
        conn.execute_batch(SCHEMA).expect("create test schema");
        migrate(&conn).expect("migrate test schema");
        conn.execute(
            "INSERT INTO events (id, name, date, time, venue, city, status, owner) VALUES (?1, ?2, '2026-01-01', '10:00', 'Venue', 'City', 'draft', 'Test')",
            (id, name),
        ).expect("insert test event");
        conn
    }

    #[test]
    fn incident_migration_preserves_legacy_reports_and_adds_response_fields() {
        let conn = Connection::open_in_memory().expect("open test database");
        conn.execute_batch(SCHEMA)
            .expect("create current database schema");
        conn.execute_batch(
            "DROP TABLE incidents;
            CREATE TABLE incidents (
                id TEXT PRIMARY KEY, title TEXT NOT NULL, severity TEXT NOT NULL,
                status TEXT NOT NULL, event_name TEXT NOT NULL, reported_by TEXT NOT NULL,
                time_label TEXT NOT NULL
            );
            INSERT INTO incidents VALUES ('legacy', 'Signal lost', 'high', 'open', 'Launch', 'Alex', '18:30');",
        ).expect("create legacy incident schema");

        migrate(&conn).expect("migrate legacy incident schema");

        let preserved: (String, String, String, String) = conn
            .query_row(
                "SELECT title, status, reported_at, history FROM incidents WHERE id='legacy'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .expect("read migrated incident");
        assert_eq!(preserved.0, "Signal lost");
        assert_eq!(preserved.1, "open");
        assert_eq!(preserved.2, "18:30");
        assert_eq!(preserved.3, "[]");
        let has_event_id: bool = conn
            .query_row(
                "SELECT COUNT(*) > 0 FROM pragma_table_info('incidents') WHERE name='event_id'",
                [],
                |row| row.get(0),
            )
            .expect("check migrated incident event field");
        assert!(has_event_id);
    }

    #[test]
    fn cue_advance_updates_both_statuses_atomically() {
        let mut db = database_with_event("event", "Test");
        db.execute_batch("INSERT INTO cues (id, position, cue, segment, duration, status, owner) VALUES ('current', 0, 'Q1', 'Opening', '', 'next', ''), ('queued', 1, 'Q2', 'Video', '', 'queued', '')")
            .expect("insert rundown");

        advance_cue(&mut db, "current", Some("queued")).expect("advance rundown");

        let current: String = db
            .query_row("SELECT status FROM cues WHERE id='current'", [], |row| {
                row.get(0)
            })
            .expect("current status");
        let queued: String = db
            .query_row("SELECT status FROM cues WHERE id='queued'", [], |row| {
                row.get(0)
            })
            .expect("next status");
        assert_eq!(current, "done");
        assert_eq!(queued, "next");
    }

    #[test]
    fn failed_cue_advance_rolls_back_current_status() {
        let mut db = database_with_event("event", "Test");
        db.execute_batch("INSERT INTO cues (id, position, cue, segment, duration, status, owner) VALUES ('current', 0, 'Q1', 'Opening', '', 'next', ''), ('queued', 1, 'Q2', 'Video', '', 'done', '')")
            .expect("insert rundown");

        assert!(advance_cue(&mut db, "current", Some("queued")).is_err());

        let current: String = db
            .query_row("SELECT status FROM cues WHERE id='current'", [], |row| {
                row.get(0)
            })
            .expect("current status");
        assert_eq!(
            current, "next",
            "first update must roll back if second update fails"
        );
    }

    #[test]
    fn schedule_swap_updates_both_rows_atomically() {
        let mut db = database_with_event("event", "Test");
        db.execute_batch("INSERT INTO event_schedule (id, event_id, name, start_time, duration, position) VALUES ('first', 'event', 'Opening', '09:00', 15, 0), ('second', 'event', 'Welcome', '09:15', 10, 1)")
            .expect("insert schedule");

        swap_schedule_items(&mut db, "event", "first", "second").expect("swap schedule");

        let first: (String, i64) = db
            .query_row(
                "SELECT start_time, position FROM event_schedule WHERE id='first'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("first item");
        let second: (String, i64) = db
            .query_row(
                "SELECT start_time, position FROM event_schedule WHERE id='second'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("second item");
        assert_eq!(first, ("09:15".into(), 1));
        assert_eq!(second, ("09:00".into(), 0));
    }

    #[test]
    fn schedule_swap_rejects_cross_event_items_without_changes() {
        let mut db = database_with_event("event", "Test");
        db.execute("INSERT INTO events (id, name, date, time, venue, city, status, owner) VALUES ('other', 'Other', '2026-01-02', '11:00', 'Venue', 'City', 'draft', 'Test')", [])
            .expect("insert second event");
        db.execute_batch("INSERT INTO event_schedule (id, event_id, name, start_time, duration, position) VALUES ('first', 'event', 'Opening', '09:00', 15, 0), ('other-item', 'other', 'Other event', '10:00', 10, 0)")
            .expect("insert schedule");

        assert!(swap_schedule_items(&mut db, "event", "first", "other-item").is_err());
        let first: (String, i64) = db
            .query_row(
                "SELECT start_time, position FROM event_schedule WHERE id='first'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("first item");
        assert_eq!(first, ("09:00".into(), 0));
    }

    #[test]
    fn restore_replaces_records_with_backup_transactionally() {
        let source = database_with_event("source-event", "Backed up event");
        source.execute(
            "INSERT INTO tasks (id, title, event_id, due, priority, assignee) VALUES ('source-task', 'Restored task', 'source-event', '2026-01-01', 'low', '')",
            [],
        ).expect("insert backed-up task");
        let mut target = database_with_event("old-event", "Existing event");

        apply_database_backup(&mut target, &source).expect("restore backup");

        let event_name: String = target
            .query_row(
                "SELECT name FROM events WHERE id='source-event'",
                [],
                |row| row.get(0),
            )
            .expect("restored event");
        let event_count: i64 = target
            .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
            .expect("event count");
        let task_count: i64 = target
            .query_row("SELECT COUNT(*) FROM tasks", [], |row| row.get(0))
            .expect("task count");
        assert_eq!(event_name, "Backed up event");
        assert_eq!(event_count, 1);
        assert_eq!(task_count, 1);
    }

    #[test]
    fn unsupported_backup_schema_is_rejected() {
        let db = super::Db(
            std::sync::Mutex::new(database_with_event("live-event", "Live")),
            std::path::PathBuf::from("unused-test.db"),
        );
        let result = super::stage_and_validate_backup(&db, "", 99);
        assert!(
            matches!(result, Err(error) if error.contains("Unsupported EventOps backup database schema"))
        );
    }

    #[test]
    fn mismatched_schema_is_rejected_before_replacement() {
        let source = database_with_event("source-event", "Backed up event");
        source
            .execute_batch("ALTER TABLE events ADD COLUMN unexpected TEXT")
            .expect("add incompatible column");
        let db = super::Db(
            std::sync::Mutex::new(database_with_event("live-event", "Live")),
            std::path::PathBuf::from("unused-test.db"),
        );
        let bytes = source
            .serialize(rusqlite::DatabaseName::Main)
            .expect("serialize source");
        let encoded =
            base64::Engine::encode(&base64::engine::general_purpose::STANDARD, &bytes[..]);
        let result = super::stage_and_validate_backup(&db, &encoded, 1);
        assert!(result.is_err());
        let live = db.0.lock().expect("lock live database");
        let existing: String = live
            .query_row("SELECT name FROM events WHERE id='live-event'", [], |row| {
                row.get(0)
            })
            .expect("existing event remains");
        assert_eq!(existing, "Live");
    }

    #[test]
    fn invalid_references_do_not_partially_replace_current_records() {
        let source = database_with_event("source-event", "Backed up event");
        source
            .execute_batch("PRAGMA foreign_keys = OFF")
            .expect("disable source references for corruption fixture");
        source.execute(
            "INSERT INTO tasks (id, title, event_id, due, priority, assignee) VALUES ('orphan-task', 'Invalid task', 'missing-event', '2026-01-01', 'low', '')",
            [],
        ).expect("insert invalid fixture");
        let mut target = database_with_event("old-event", "Existing event");

        assert!(apply_database_backup(&mut target, &source).is_err());

        let name: String = target
            .query_row("SELECT name FROM events WHERE id='old-event'", [], |row| {
                row.get(0)
            })
            .expect("original event remains");
        let count: i64 = target
            .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
            .expect("event count");
        assert_eq!(name, "Existing event");
        assert_eq!(count, 1);
    }
}
