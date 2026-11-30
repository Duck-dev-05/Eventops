export const CLOUD_BACKUP_TABLES = [
  "events", "tasks", "team_members", "team_departments", "team_roles", "event_crew", "event_crew_roles", "activity", "event_schedule", "cues", "media_assets", "zones", "incidents", "displays", "event_files", "event_file_folders",
] as const;
export type TableName = typeof CLOUD_BACKUP_TABLES[number];
export type DbRow = Record<string, unknown>;
export type CloudTables = Record<TableName, DbRow[]>;

export interface CloudBackupSummary {
  id: string;
  createdAt: string;
  appVersion: string;
  totalBytes: number;
  records: number;
  eventCount: number;
  mediaFiles: number;
  eventFiles: number;
  parts: number;
}

export interface PreparedCloudRestore {
  summary: CloudBackupSummary;
  tables: CloudTables;
  media: Array<{ id: string; blob: Blob }>;
  eventFiles: Array<{ id: string; eventId: string; name: string; type: string; size: number; uploadedAt: string; uploader: string; folder: string; blob: Blob }>;
  eventFolders: DbRow[];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Remap every row/foreign key so restoring never overwrites existing cloud records. */
export function remapCloudBackupRows(prepared: PreparedCloudRestore, userId: string) {
  const source = prepared.tables;
  const idTables: TableName[] = ["events", "tasks", "team_members", "team_departments", "team_roles", "activity", "event_schedule", "cues", "media_assets", "zones", "incidents", "displays", "event_files", "event_file_folders"];
  const ids = new Map<string, string>();
  for (const table of idTables) for (const row of source[table]) {
    if (typeof row.id !== "string" || !row.id) throw new Error(`Backup contains an invalid ${table} ID.`);
    if (ids.has(`${table}:${row.id}`)) throw new Error(`Backup contains duplicate ${table} IDs.`);
    ids.set(`${table}:${row.id}`, crypto.randomUUID());
  }
  const required = (table: TableName, value: unknown, context: string): string => {
    const id = typeof value === "string" ? ids.get(`${table}:${value}`) : null;
    if (!id) throw new Error(`Backup has an unresolved ${table} reference in ${context}.`);
    return id;
  };
  const optional = (table: TableName, value: unknown, context: string): string | null => value == null || value === "" ? null : required(table, value, context);
  const eventId = (value: unknown, context: string) => required("events", value, context);
  const memberId = (value: unknown, context: string) => optional("team_members", value, context);
  const departmentId = (value: unknown, context: string) => optional("team_departments", value, context);
  const roleId = (value: unknown, context: string) => required("team_roles", value, context);
  const mediaId = (value: unknown, context: string) => optional("media_assets", value, context);
  const rows = {} as Record<TableName, DbRow[]>;
  rows.events = source.events.map((row) => ({ ...row, id: required("events", row.id, "events"), name: `${text(row.name)} (restored)`, status: "draft", owner_id: userId }));
  rows.team_members = source.team_members.map((row) => ({ ...row, id: required("team_members", row.id, "team_members"), created_by: userId }));
  rows.team_departments = source.team_departments.map((row) => ({ ...row, id: required("team_departments", row.id, "team_departments"), event_id: eventId(row.event_id, "team_departments"), coordinator_id: memberId(row.coordinator_id, "team_departments.coordinator_id") }));
  rows.team_roles = source.team_roles.map((row) => ({ ...row, id: required("team_roles", row.id, "team_roles"), event_id: eventId(row.event_id, "team_roles") }));
  rows.event_crew = source.event_crew.map((row) => ({ ...row, event_id: eventId(row.event_id, "event_crew.event_id"), member_id: required("team_members", row.member_id, "event_crew.member_id"), department_id: departmentId(row.department_id, "event_crew.department_id") }));
  rows.event_crew_roles = source.event_crew_roles.map((row) => ({ ...row, event_id: eventId(row.event_id, "event_crew_roles.event_id"), member_id: required("team_members", row.member_id, "event_crew_roles.member_id"), role_id: roleId(row.role_id, "event_crew_roles.role_id") }));
  rows.tasks = source.tasks.map((row) => ({ ...row, id: required("tasks", row.id, "tasks"), event_id: eventId(row.event_id, "tasks.event_id"), member_id: memberId(row.member_id, "tasks.member_id"), department_id: departmentId(row.department_id, "tasks.department_id") }));
  rows.event_schedule = source.event_schedule.map((row) => ({ ...row, id: required("event_schedule", row.id, "event_schedule"), event_id: eventId(row.event_id, "event_schedule.event_id"), member_id: memberId(row.member_id, "event_schedule.member_id"), department_id: departmentId(row.department_id, "event_schedule.department_id") }));
  rows.activity = source.activity.map((row) => ({ ...row, id: required("activity", row.id, "activity"), event_id: optional("events", row.event_id, "activity.event_id") }));
  rows.media_assets = source.media_assets.map((row) => ({ ...row, id: required("media_assets", row.id, "media_assets"), owner_id: userId, event_name: typeof row.event_name === "string" ? `${row.event_name} (restored)` : "" }));
  rows.cues = source.cues.map((row) => ({ ...row, id: required("cues", row.id, "cues"), owner_id: userId, media_asset_id: mediaId(row.media_asset_id, "cues.media_asset_id"), status: "queued" }));
  rows.zones = source.zones.map((row) => ({ ...row, id: required("zones", row.id, "zones"), owner_id: userId, checked_in: 0, status: "closed" }));
  rows.incidents = source.incidents.map((row) => ({
    ...row,
    id: required("incidents", row.id, "incidents"),
    owner_id: userId,
    event_id: optional("events", row.event_id, "incidents.event_id"),
    assigned_to: optional("team_members", row.assigned_to, "incidents.assigned_to"),
    status: "resolved",
    resolved_at: row.resolved_at ?? row.updated_at ?? row.created_at ?? null,
  }));
  rows.displays = source.displays.map((row) => ({ ...row, id: required("displays", row.id, "displays"), owner_id: userId, connection: "disconnected", adjustable: false }));
  rows.event_file_folders = source.event_file_folders.map((row) => ({ ...row, id: required("event_file_folders", row.id, "event_file_folders"), event_id: eventId(row.event_id, "event_file_folders") }));
  rows.event_files = source.event_files.map((row) => ({ ...row, id: required("event_files", row.id, "event_files"), event_id: eventId(row.event_id, "event_files.event_id"), folder: optional("event_file_folders", row.folder, "event_files.folder") ?? "" }));
  const media = prepared.media.map(({ id, blob }) => ({ id: required("media_assets", id, "media files"), blob }));
  const eventFiles = prepared.eventFiles.map((file) => ({ ...file, id: required("event_files", file.id, "Event Files binaries"), eventId: eventId(file.eventId, "Event Files binaries") }));
  return { rows, media, eventFiles };
}
