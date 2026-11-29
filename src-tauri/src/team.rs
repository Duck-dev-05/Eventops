//! Team Management commands: the person directory, per-event crew, departments and roles.
use crate::db::Db;
use rusqlite::params;
use serde::Deserialize;
use tauri::State;

fn lock(db: &Db) -> Result<std::sync::MutexGuard<'_, rusqlite::Connection>, String> {
    db.0.lock().map_err(|e| e.to_string())
}

/// Initials of a name: the first letter of its first two words, uppercased (same rule as the UI).
fn initials(name: &str) -> String {
    name.split_whitespace()
        .take(2)
        .filter_map(|w| w.chars().next())
        .flat_map(|c| c.to_uppercase())
        .collect()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberInput {
    id: String,
    name: String,
    email: String,
    phone: String,
    /// Job title, stored in team_members.role.
    title: String,
}

#[tauri::command]
pub fn team_member_save(db: State<'_, Db>, input: MemberInput) -> Result<(), String> {
    lock(&db)?
        .execute(
            "INSERT INTO team_members (id, name, role, events_count, presence, email, phone)
             VALUES (?1, ?2, ?3, 0, 'offline', ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, role = excluded.role,
               email = excluded.email, phone = excluded.phone",
            params![input.id, input.name, input.title, input.email, input.phone],
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrewInput {
    event_id: String,
    member_id: String,
    department_id: Option<String>,
    status: String,
    shift_start: String,
    shift_end: String,
    role_ids: Vec<String>,
}

/// Adds a person to an event or updates their department, status, shift and roles.
#[tauri::command]
pub fn crew_save(db: State<'_, Db>, input: CrewInput) -> Result<(), String> {
    let mut conn = lock(&db)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO event_crew (event_id, member_id, department_id, status, shift_start, shift_end)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(event_id, member_id) DO UPDATE SET department_id = excluded.department_id,
           status = excluded.status, shift_start = excluded.shift_start, shift_end = excluded.shift_end",
        params![
            input.event_id, input.member_id, input.department_id, input.status,
            input.shift_start, input.shift_end
        ],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "DELETE FROM event_crew_roles WHERE event_id = ?1 AND member_id = ?2",
        params![input.event_id, input.member_id],
    )
    .map_err(|e| e.to_string())?;
    for role_id in &input.role_ids {
        tx.execute(
            "INSERT INTO event_crew_roles (event_id, member_id, role_id) VALUES (?1, ?2, ?3)",
            params![input.event_id, input.member_id, role_id],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())
}

/// Removes a person from an event. Their roles are dropped and their tasks on that event become unassigned.
#[tauri::command]
pub fn crew_remove(db: State<'_, Db>, event_id: String, member_id: String) -> Result<(), String> {
    let mut conn = lock(&db)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    // Tasks the person owned fall back to their department (if any), so the initials cache stays right.
    let owned: Vec<(String, Option<String>)> = {
        let mut stmt = tx
            .prepare(
                "SELECT t.id, d.name FROM tasks t LEFT JOIN team_departments d ON d.id = t.department_id
                 WHERE t.event_id = ?1 AND t.member_id = ?2",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![event_id, member_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };
    for (task_id, dept_name) in owned {
        let assignee = dept_name.as_deref().map(initials).unwrap_or_default();
        tx.execute(
            "UPDATE tasks SET member_id = NULL, assignee = ?1 WHERE id = ?2",
            params![assignee, task_id],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute(
        "DELETE FROM event_crew WHERE event_id = ?1 AND member_id = ?2",
        params![event_id, member_id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DepartmentInput {
    id: String,
    event_id: String,
    name: String,
    description: String,
    coordinator_id: Option<String>,
    position: i64,
}

#[tauri::command]
pub fn department_save(db: State<'_, Db>, input: DepartmentInput) -> Result<(), String> {
    lock(&db)?
        .execute(
            "INSERT INTO team_departments (id, event_id, name, description, coordinator_id, position)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description,
               coordinator_id = excluded.coordinator_id, position = excluded.position",
            params![
                input.id, input.event_id, input.name, input.description, input.coordinator_id, input.position
            ],
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Deleting a department keeps its people and tasks; they become unassigned from it (foreign keys set NULL).
#[tauri::command]
pub fn department_delete(db: State<'_, Db>, id: String) -> Result<(), String> {
    let mut conn = lock(&db)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    // Tasks assigned only to this department lose their assignee initials.
    tx.execute(
        "UPDATE tasks SET assignee = '' WHERE department_id = ?1 AND member_id IS NULL",
        params![id],
    )
    .map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM team_departments WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoleInput {
    id: String,
    event_id: String,
    name: String,
    responsibilities: String,
}

#[tauri::command]
pub fn role_save(db: State<'_, Db>, input: RoleInput) -> Result<(), String> {
    lock(&db)?
        .execute(
            "INSERT INTO team_roles (id, event_id, name, responsibilities) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, responsibilities = excluded.responsibilities",
            params![input.id, input.event_id, input.name, input.responsibilities],
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn role_delete(db: State<'_, Db>, id: String) -> Result<(), String> {
    lock(&db)?
        .execute("DELETE FROM team_roles WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}
