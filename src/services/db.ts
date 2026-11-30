import { invoke } from "@tauri-apps/api/core";
import { cloudConfigured } from "./supabase";
import { cloudWrite, loadCloudSnapshot, mapCloudSnapshot } from "./cloud-db";
import type {
  ActivityItem,
  CrewAssignment,
  CueItem,
  Department,
  DisplayDevice,
  EventItem,
  IncidentHistoryEntry,
  IncidentItem,
  MediaAsset,
  ScheduleItem,
  TaskItem,
  TeamMember,
  TeamRole,
  ZoneItem,
} from "../data";

/** Raw row shapes as stored in SQLite (snake_case, 0/1 booleans, JSON text arrays). */
type Row = Record<string, unknown>;
type RawSnapshot = Record<string, Row[]>;

export interface DatabaseSnapshot {
  events: EventItem[];
  tasks: TaskItem[];
  team: TeamMember[];
  departments: Department[];
  roles: TeamRole[];
  crew: CrewAssignment[];
  activity: ActivityItem[];
  schedule: ScheduleItem[];
  cues: CueItem[];
  mediaAssets: MediaAsset[];
  zones: ZoneItem[];
  incidents: IncidentItem[];
  displays: DisplayDevice[];
}

const str = (v: unknown) => String(v ?? "");
const num = (v: unknown) => Number(v ?? 0);
const bool = (v: unknown) => Number(v) === 1;
const list = <T>(v: unknown): T[] => (typeof v === "string" ? (JSON.parse(v) as T[]) : []);

function mapDisplay(r: Row): DisplayDevice {
  return {
    id: str(r.id),
    order: num(r.order_no),
    name: str(r.name),
    shortName: str(r.short_name),
    deviceKey: str(r.device_key),
    connection: r.connection as DisplayDevice["connection"],
    isPrimary: bool(r.is_primary),
    resolution: str(r.resolution),
    refresh: num(r.refresh),
    orientation: r.orientation as DisplayDevice["orientation"],
    scale: num(r.scale),
    pos: { x: num(r.pos_x), y: num(r.pos_y), w: num(r.pos_w), h: num(r.pos_h) },
    supportedResolutions: list<string>(r.supported_resolutions),
    supportedRefreshRates: list<number>(r.supported_refresh_rates),
    adjustable: bool(r.adjustable),
    note: str(r.note),
  };
}

/**
 * Reads the local EventOps database through the Tauri backend.
 * Returns null outside the Tauri shell (e.g. `vite` in a browser), so callers keep using src/data.ts.
 */
export async function loadLocalEventRecords(): Promise<EventItem[]> {
  if (!inTauri()) return [];
  const raw = await invoke<RawSnapshot>("db_snapshot");
  return (raw.events ?? []).map((r) => ({
    id: str(r.id),
    name: str(r.name),
    date: str(r.date),
    time: str(r.time),
    venue: str(r.venue),
    city: str(r.city),
    status: r.status as EventItem["status"],
    attendees: num(r.attendees),
    capacity: num(r.capacity),
    owner: str(r.owner),
    tasksDone: num(r.tasks_done),
    tasksTotal: num(r.tasks_total),
  }));
}

export async function loadLocalEventFilesForName(name: string): Promise<{ files: Array<{ id: string; eventId: string; name: string; type: string; size: number; uploadedAt: string; uploader: string; folder: string; blob: Blob }>; folders: Array<{ id: string; eventId: string; name: string }> }> {
  if (!inTauri()) return { files: [], folders: [] };
  const localEvents = await loadLocalEventRecords();
  const matching = localEvents.filter((event) => event.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (matching.length > 1) throw new Error(`More than one local event is named “${name}”. Rename one locally before syncing its files.`);
  const eventIds = new Set(matching.map((event) => event.id));
  if (!eventIds.size) return { files: [], folders: [] };
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("eventops-event-files", 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("files")) database.createObjectStore("files", { keyPath: "id" });
      if (!database.objectStoreNames.contains("folders")) database.createObjectStore("folders", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local event file storage."));
  });
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["files", "folders"]);
    const filesRequest = tx.objectStore("files").getAll();
    const foldersRequest = tx.objectStore("folders").getAll();
    tx.oncomplete = () => {
      db.close();
      const files = (filesRequest.result as Array<{ id: string; eventId: string; name: string; type: string; size: number; uploadedAt: string; uploader: string; folder: string; blob: Blob }>).filter((file) => eventIds.has(file.eventId));
      const folders = (foldersRequest.result as Array<{ id: string; eventId: string; name: string }>).filter((item) => eventIds.has(item.eventId));
      resolve({ files, folders });
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error("Could not read local event file storage."));
    };
  });
}

export async function loadLocalMediaAssets(): Promise<MediaAsset[]> {
  if (!inTauri()) return [];
  const raw = await invoke<RawSnapshot>("db_snapshot");
  return (raw.media_assets ?? []).map((r) => ({
    id: str(r.id),
    name: str(r.name),
    kind: r.kind as MediaAsset["kind"],
    size: str(r.size),
    event: str(r.event_name),
    folderPath: str(r.folder_path),
    uploader: str(r.uploader),
    updated: str(r.updated_label),
    status: r.status as MediaAsset["status"],
  }));
}

export async function loadDatabase(): Promise<DatabaseSnapshot | null> {
  if (cloudConfigured) return mapCloudSnapshot(await loadCloudSnapshot()) as DatabaseSnapshot;
  if (!("__TAURI_INTERNALS__" in window)) return null;
  const raw = await invoke<RawSnapshot>("db_snapshot");
  return {
    events: raw.events.map((r) => ({
      id: str(r.id),
      name: str(r.name),
      date: str(r.date),
      time: str(r.time),
      venue: str(r.venue),
      city: str(r.city),
      status: r.status as EventItem["status"],
      attendees: num(r.attendees),
      capacity: num(r.capacity),
      owner: str(r.owner),
      tasksDone: num(r.tasks_done),
      tasksTotal: num(r.tasks_total),
    })),
    tasks: raw.tasks.map((r) => ({
      id: str(r.id),
      title: str(r.title),
      eventId: str(r.event_id),
      due: str(r.due),
      priority: r.priority as TaskItem["priority"],
      assignee: str(r.assignee),
      done: bool(r.done),
      description: str(r.description),
      progress: bool(r.blocked) ? "blocked" : (r.progress as TaskItem["progress"]),
      memberId: r.member_id ? str(r.member_id) : null,
      departmentId: r.department_id ? str(r.department_id) : null,
    })),
    team: raw.team_members.map((r) => ({
      id: str(r.id),
      name: str(r.name),
      email: str(r.email),
      phone: str(r.phone),
      title: str(r.role),
      events: num(r.events_count),
      presence: r.presence as TeamMember["presence"],
    })),
    departments: raw.team_departments.map((r) => ({
      id: str(r.id),
      eventId: str(r.event_id),
      name: str(r.name),
      description: str(r.description),
      coordinatorId: r.coordinator_id ? str(r.coordinator_id) : null,
      position: num(r.position),
    })),
    roles: raw.team_roles.map((r) => ({
      id: str(r.id),
      eventId: str(r.event_id),
      name: str(r.name),
      responsibilities: str(r.responsibilities),
    })),
    crew: raw.event_crew.map((r) => {
      const eventId = str(r.event_id);
      const memberId = str(r.member_id);
      return {
        eventId,
        memberId,
        departmentId: r.department_id ? str(r.department_id) : null,
        status: r.status as CrewAssignment["status"],
        shiftStart: str(r.shift_start),
        shiftEnd: str(r.shift_end),
        roleIds: raw.event_crew_roles
          .filter((x) => str(x.event_id) === eventId && str(x.member_id) === memberId)
          .map((x) => str(x.role_id)),
      };
    }),
    activity: raw.activity.map((r) => ({
      id: str(r.id),
      eventId: r.event_id ? str(r.event_id) : undefined,
      actor: str(r.actor),
      action: str(r.action),
      target: str(r.target),
      time: str(r.time_label),
    })),
    schedule: (raw.event_schedule ?? []).map((r) => ({
      id: str(r.id),
      eventId: str(r.event_id),
      name: str(r.name),
      startTime: str(r.start_time),
      duration: num(r.duration),
      memberId: r.member_id ? str(r.member_id) : null,
      departmentId: r.department_id ? str(r.department_id) : null,
      status: r.status as ScheduleItem["status"],
      notes: str(r.notes),
      position: num(r.position),
    })),
    cues: [...(raw.cues ?? [])].sort((a, b) => num(a.position) - num(b.position)).map((r) => ({
      id: str(r.id),
      cue: str(r.cue),
      segment: str(r.segment),
      duration: str(r.duration),
      status: r.status as CueItem["status"],
      owner: str(r.owner),
      mediaAssetId: r.media_asset_id ? str(r.media_asset_id) : null,
    })),
    mediaAssets: raw.media_assets.map((r) => ({
      id: str(r.id),
      name: str(r.name),
      kind: r.kind as MediaAsset["kind"],
      size: str(r.size),
      event: str(r.event_name),
      folderPath: str(r.folder_path),
      uploader: str(r.uploader),
      updated: str(r.updated_label),
      status: r.status as MediaAsset["status"],
    })),
    zones: raw.zones.map((r) => ({
      id: str(r.id),
      zone: str(r.zone),
      checkedIn: num(r.checked_in),
      capacity: num(r.capacity),
      status: r.status as ZoneItem["status"],
    })),
    incidents: raw.incidents.map((r) => ({
      id: str(r.id),
      title: str(r.title),
      severity: r.severity as IncidentItem["severity"],
      status: r.status as IncidentItem["status"],
      event: str(r.event_name),
      eventId: r.event_id ? str(r.event_id) : null,
      reportedBy: str(r.reported_by),
      time: str(r.time_label),
      description: str(r.description),
      assignedTo: r.assigned_to ? str(r.assigned_to) : null,
      resolution: str(r.resolution),
      reportedAt: str(r.reported_at || r.time_label),
      createdAt: str(r.created_at || r.reported_at || r.time_label),
      updatedAt: str(r.updated_at || r.reported_at || r.time_label),
      resolvedAt: r.resolved_at ? str(r.resolved_at) : null,
      history: list<IncidentHistoryEntry>(r.history),
    })),
    displays: raw.displays.map(mapDisplay),
  };
}

/* ---------- Writes ----------
 * Each write runs a Tauri command. Outside the Tauri shell there is no database, so writes are no-ops
 * and the change lives in memory for the session (same as the existing task toggle). */

const inTauri = () => "__TAURI_INTERNALS__" in window;

async function write(command: string, args: Record<string, unknown>): Promise<void> {
  if (cloudConfigured) {
    await cloudWrite(command, args);
    return;
  }
  if (!inTauri()) return;
  await invoke(command, args);
}

export const saveMemberRecord = (input: Pick<TeamMember, "id" | "name" | "email" | "phone" | "title">) =>
  write("team_member_save", { input });

export const saveCrewRecord = (input: CrewAssignment) => write("crew_save", { input });

export const removeCrewRecord = (eventId: string, memberId: string) =>
  write("crew_remove", { eventId, memberId });

export const saveDepartmentRecord = (input: Department) => write("department_save", { input });

export const deleteDepartmentRecord = (id: string) => write("department_delete", { id });

export const saveRoleRecord = (input: TeamRole) => write("role_save", { input });

export const deleteRoleRecord = (id: string) => write("role_delete", { id });

export const saveTaskRecord = (input: TaskItem) => write("task_save", { input });
export const deleteTaskRecord = (id: string) => write("task_delete", { id });
export const saveScheduleRecord = (input: ScheduleItem) => write("schedule_save", { input });
export const swapScheduleRecords = (eventId: string, firstId: string, secondId: string) =>
  write("schedule_swap", { eventId, firstId, secondId });
export const deleteScheduleRecord = (id: string) => write("schedule_delete", { id });
export const logActivityRecord = (input: ActivityItem) => write("activity_log", { input });
export const saveCueStatusRecord = (id: string, status: CueItem["status"]) => write("cue_status_set", { id, status });
export const advanceCueRecord = (currentCueId: string, nextCueId: string | null) =>
  write("cue_advance", { currentCueId, nextCueId });
export const saveCueRecord = (input: CueItem, position: number) => write("cue_save", { input: { ...input, position } });
export const saveZoneRecord = (input: ZoneItem) => write("zone_save", { input });
export const saveIncidentRecord = (input: IncidentItem) => write("incident_save", { input });
export const saveMediaRecord = (input: MediaAsset) => write("media_save", { input });
export async function deleteMediaRecord(id: string): Promise<void> {
  if (!cloudConfigured && !inTauri()) {
    throw new Error("Media deletion requires a connected database. Run the app in desktop mode or configure cloud sync.");
  }
  await write("media_delete", { id });
}

export const saveEventRecord = (input: EventItem) => write("event_save", { input });
