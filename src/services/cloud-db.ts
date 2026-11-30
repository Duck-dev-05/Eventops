import type { ActivityItem, CrewAssignment, CueItem, Department, EventItem, IncidentHistoryEntry, IncidentItem, MediaAsset, ScheduleItem, TaskItem, TeamMember, TeamRole, ZoneItem } from "../data";
import { requireSupabase } from "./supabase";

type Row = Record<string, unknown>;
const list = <T>(value: unknown): T[] => typeof value === "string" ? JSON.parse(value) as T[] : [];
const str = (value: unknown) => String(value ?? "");
const num = (value: unknown) => Number(value ?? 0);
const bool = (value: unknown) => value === true || Number(value) === 1;

export async function loadCloudSnapshot() {
  const client = requireSupabase();
  const names = ["events", "tasks", "team_members", "team_departments", "team_roles", "event_crew", "event_crew_roles", "activity", "event_schedule", "cues", "media_assets", "zones", "incidents", "displays"];
  const results = await Promise.all(names.map(async (name) => {
    const result = await client.from(name).select("*");
    if (result.error) {
      const detail = result.error as typeof result.error & { code?: string; details?: string; hint?: string };
      const reason = detail.code === "42501"
        ? "The signed-in role is missing table privileges. Re-run the EventOps Supabase migration; it grants authenticated access while leaving row-level security enabled."
        : detail.message;
      const error = new Error(`Supabase could not read public.${name} (${detail.code ?? "permission error"}): ${reason}${detail.hint ? ` Hint: ${detail.hint}` : ""}`);
      Object.assign(error, { table: name, code: detail.code, details: detail.details, hint: detail.hint });
      throw error;
    }
    return [name, (result.data ?? []) as Row[]] as const;
  }));
  return Object.fromEntries(results);
}

export interface CloudEventFileRecord {
  id: string;
  event_id: string;
  name: string;
  type: string;
  size: number;
  uploaded_at: string;
  uploader: string;
  folder: string;
}

export interface CloudEventFolderRecord {
  id: string;
  event_id: string;
  name: string;
}

export async function loadCloudEventFiles(eventId: string): Promise<{ files: CloudEventFileRecord[]; folders: CloudEventFolderRecord[] }> {
  const client = requireSupabase();
  const [files, folders] = await Promise.all([
    client.from("event_files").select("id,event_id,name,file_type,size,uploaded_at,uploader,folder").eq("event_id", eventId),
    client.from("event_file_folders").select("id,event_id,name").eq("event_id", eventId),
  ]);
  if (files.error) throw files.error;
  if (folders.error) throw folders.error;
  return {
    files: (files.data ?? []).map((row) => ({ id: row.id, event_id: row.event_id, name: row.name, type: row.file_type, size: row.size, uploaded_at: row.uploaded_at, uploader: row.uploader, folder: row.folder } as CloudEventFileRecord)),
    folders: folders.data as CloudEventFolderRecord[],
  };
}

export async function saveCloudEventFile(record: CloudEventFileRecord): Promise<void> {
  const { type, ...rest } = record;
  const { error } = await requireSupabase().from("event_files").upsert({ ...rest, file_type: type });
  if (error) throw error;
}

export async function deleteCloudEventFile(id: string): Promise<void> {
  const { error } = await requireSupabase().from("event_files").delete().eq("id", id);
  if (error) throw error;
}

export async function saveCloudEventFolder(record: CloudEventFolderRecord): Promise<void> {
  const { error } = await requireSupabase().from("event_file_folders").upsert(record);
  if (error) throw error;
}

export function subscribeCloudEventFiles(eventId: string, onChange: () => void, onError: (error: unknown) => void): () => void {
  const client = requireSupabase();
  const channel = client.channel(`event-files-${eventId}-${crypto.randomUUID()}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "event_files", filter: `event_id=eq.${eventId}` }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "event_file_folders", filter: `event_id=eq.${eventId}` }, onChange)
    .subscribe((status, error) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") onError(error ?? new Error(`Event file sync ${status.toLowerCase()}.`));
    });
  return () => { void client.removeChannel(channel); };
}

export async function cloudWrite(command: string, args: Record<string, unknown>) {
  const client = requireSupabase();
  const input = (args.input ?? {}) as Record<string, unknown>;
  let result: { error: { message: string; code?: string; details?: string; hint?: string } | null };
  switch (command) {
    case "event_save": {
      const value = input as unknown as EventItem;
      const { data: authData, error: authError } = await client.auth.getUser();
      if (authError) throw new Error(`Could not verify the signed-in Supabase user: ${authError.message}`);
      if (!authData.user) throw new Error("Sign in to Supabase before creating an event.");

      const { data: existing, error: lookupError } = await client.from("events").select("id").eq("id", value.id).maybeSingle();
      if (lookupError) throw new Error(`Could not check event ownership before saving: ${lookupError.message}`);
      const row = {
        name: value.name, date: value.date, time: value.time, venue: value.venue,
        city: value.city, status: value.status, attendees: value.attendees, capacity: value.capacity,
        owner: value.owner, tasks_done: value.tasksDone, tasks_total: value.tasksTotal,
      };
      result = existing
        ? await client.from("events").update(row).eq("id", value.id)
        : await client.from("events").insert({ id: value.id, ...row, owner_id: authData.user.id });
      break;
    }
    case "task_save": {
      const value = input as unknown as TaskItem;
      result = await client.from("tasks").upsert({ id: value.id, title: value.title, description: value.description ?? "", event_id: value.eventId, due: value.due, priority: value.priority, assignee: value.assignee, done: value.progress === "done", progress: value.progress === "blocked" ? "todo" : value.progress, blocked: value.progress === "blocked", member_id: value.memberId, department_id: value.departmentId });
      break;
    }
    case "task_delete":
      result = await client.from("tasks").delete().eq("id", args.id as string);
      break;
    case "team_member_save": {
      const value = input as unknown as Pick<TeamMember, "id" | "name" | "email" | "phone" | "title">;
      result = await client.from("team_members").upsert({ id: value.id, name: value.name, email: value.email, phone: value.phone, role: value.title, events_count: 0, presence: "offline" });
      break;
    }
    case "crew_save": {
      const value = input as unknown as CrewAssignment;
      const crew = await client.from("event_crew").upsert({ event_id: value.eventId, member_id: value.memberId, department_id: value.departmentId, status: value.status, shift_start: value.shiftStart, shift_end: value.shiftEnd });
      if (crew.error) throw crew.error;
      const removed = await client.from("event_crew_roles").delete().eq("event_id", value.eventId).eq("member_id", value.memberId);
      if (removed.error) throw removed.error;
      if (value.roleIds.length) {
        const roles = await client.from("event_crew_roles").insert(value.roleIds.map((roleId) => ({ event_id: value.eventId, member_id: value.memberId, role_id: roleId })));
        if (roles.error) throw roles.error;
      }
      return;
    }
    case "crew_remove": {
      const removed = await client.from("event_crew").delete().eq("event_id", args.eventId as string).eq("member_id", args.memberId as string);
      if (removed.error) throw removed.error;
      return;
    }
    case "department_save": {
      const value = input as unknown as Department;
      result = await client.from("team_departments").upsert({ id: value.id, event_id: value.eventId, name: value.name, description: value.description, coordinator_id: value.coordinatorId, position: value.position });
      break;
    }
    case "department_delete":
      result = await client.from("team_departments").delete().eq("id", args.id as string);
      break;
    case "role_save": {
      const value = input as unknown as TeamRole;
      result = await client.from("team_roles").upsert({ id: value.id, event_id: value.eventId, name: value.name, responsibilities: value.responsibilities });
      break;
    }
    case "role_delete":
      result = await client.from("team_roles").delete().eq("id", args.id as string);
      break;
    case "schedule_save": {
      const value = input as unknown as ScheduleItem;
      result = await client.from("event_schedule").upsert({ id: value.id, event_id: value.eventId, name: value.name, start_time: value.startTime, duration: value.duration, member_id: value.memberId, department_id: value.departmentId, status: value.status, notes: value.notes, position: value.position });
      break;
    }
    case "schedule_swap": {
      const { error } = await client.rpc("swap_schedule_items", {
        target_event_id: args.eventId as string,
        first_id: args.firstId as string,
        second_id: args.secondId as string,
      });
      if (error) throw error;
      return;
    }
    case "schedule_delete":
      result = await client.from("event_schedule").delete().eq("id", args.id as string);
      break;
    case "activity_log": {
      const value = input as unknown as ActivityItem;
      result = await client.from("activity").insert({ id: value.id, event_id: value.eventId, actor: value.actor, action: value.action, target: value.target, time_label: value.time });
      break;
    }
    case "cue_save": {
      const value = input as unknown as CueItem & { position: number };
      result = await client.from("cues").upsert({ id: value.id, position: value.position, cue: value.cue, segment: value.segment, duration: value.duration, status: value.status, owner: value.owner, media_asset_id: value.mediaAssetId ?? null });
      break;
    }
    case "zone_save": {
      const value = input as unknown as ZoneItem;
      result = await client.from("zones").upsert({ id: value.id, zone: value.zone, checked_in: value.checkedIn, capacity: value.capacity, status: value.status });
      break;
    }
    case "incident_save": {
      const value = input as unknown as IncidentItem;
      result = await client.from("incidents").upsert({
        id: value.id, title: value.title, severity: value.severity, status: value.status,
        event_id: value.eventId ?? null, event_name: value.event, reported_by: value.reportedBy, time_label: value.time,
        description: value.description ?? "", assigned_to: value.assignedTo ?? null,
        resolution: value.resolution ?? "", reported_at: value.reportedAt || value.time,
        created_at: value.createdAt || value.reportedAt || value.time,
        updated_at: value.updatedAt || value.reportedAt || value.time,
        resolved_at: value.resolvedAt ?? null, history: value.history ?? [],
      });
      break;
    }
    case "media_save": {
      const value = input as unknown as MediaAsset;
      result = await client.from("media_assets").upsert({ id: value.id, name: value.name, kind: value.kind, size: value.size, event_name: value.event, folder_path: value.folderPath ?? "", uploader: value.uploader, updated_label: value.updated, status: value.status });
      break;
    }
    case "media_delete": {
      const id = args.id as string;
      const { error } = await client.rpc("delete_media_asset", { target_id: id });
      if (error) throw error;
      return;
    }
    case "cue_advance": {
      const { error } = await client.rpc("advance_cue", {
        current_cue_id: args.currentCueId as string,
        next_cue_id: args.nextCueId as string | null,
      });
      if (error) throw error;
      return;
    }
    case "cue_status_set":
      result = await client.from("cues").update({ status: args.status as string }).eq("id", args.id as string);
      break;
    default: throw new Error(`Unsupported cloud database operation: ${command}`);
  }
  if (result.error) {
    const { code, message, details, hint } = result.error;
    const repair = code === "42501"
      ? " Re-run supabase/eventops_complete_setup.sql in the Supabase SQL Editor as the project owner; this restores EventOps grants and RLS policies without disabling RLS."
      : "";
    throw new Error(`Supabase write failed${code ? ` (${code})` : ""}: ${message}${details ? ` Details: ${details}` : ""}${hint ? ` Hint: ${hint}` : ""}${repair}`);
  }
}

export function subscribeCloudSnapshot(onSnapshot: (snapshot: ReturnType<typeof mapCloudSnapshot>) => void, onError: (error: unknown) => void) {
  const client = requireSupabase();
  const tables = ["events", "event_members", "tasks", "team_members", "team_departments", "team_roles", "event_crew", "event_crew_roles", "activity", "event_schedule", "cues", "media_assets", "zones", "incidents", "displays"];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let loading = false;
  let dirty = false;
  const refresh = async () => {
    if (loading) { dirty = true; return; }
    loading = true;
    try {
      onSnapshot(mapCloudSnapshot(await loadCloudSnapshot()));
    } catch (error) {
      onError(error);
    } finally {
      loading = false;
      if (dirty) { dirty = false; void refresh(); }
    }
  };
  const channel = client.channel(`eventops-shared-${crypto.randomUUID()}`);
  for (const table of tables) channel.on("postgres_changes", { event: "*", schema: "public", table }, () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void refresh(), 250);
  });
  channel.subscribe((status, error) => {
    if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") onError(error ?? new Error(`Supabase Realtime subscription ${status.toLowerCase()}.`));
  });
  return () => {
    if (timer) clearTimeout(timer);
    void client.removeChannel(channel);
  };
}

export function mapCloudSnapshot(tables: Record<string, Row[]>) {
  const table = (name: string) => tables[name] ?? [];
  const rolesByCrew = table("event_crew_roles");
  return {
    events: table("events").map((r) => ({ id: str(r.id), name: str(r.name), date: str(r.date), time: str(r.time), venue: str(r.venue), city: str(r.city), status: r.status as EventItem["status"], attendees: num(r.attendees), capacity: num(r.capacity), owner: str(r.owner), tasksDone: num(r.tasks_done), tasksTotal: num(r.tasks_total) })),
    tasks: table("tasks").map((r) => ({ id: str(r.id), title: str(r.title), description: str(r.description), eventId: str(r.event_id), due: str(r.due), priority: r.priority as TaskItem["priority"], assignee: str(r.assignee), done: bool(r.done), progress: bool(r.blocked) ? "blocked" as const : r.progress as TaskItem["progress"], memberId: r.member_id ? str(r.member_id) : null, departmentId: r.department_id ? str(r.department_id) : null })),
    team: table("team_members").map((r) => ({ id: str(r.id), name: str(r.name), email: str(r.email), phone: str(r.phone), title: str(r.role), events: num(r.events_count), presence: r.presence as TeamMember["presence"] })),
    departments: table("team_departments").map((r) => ({ id: str(r.id), eventId: str(r.event_id), name: str(r.name), description: str(r.description), coordinatorId: r.coordinator_id ? str(r.coordinator_id) : null, position: num(r.position) })),
    roles: table("team_roles").map((r) => ({ id: str(r.id), eventId: str(r.event_id), name: str(r.name), responsibilities: str(r.responsibilities) })),
    crew: table("event_crew").map((r) => { const eventId = str(r.event_id); const memberId = str(r.member_id); return { eventId, memberId, departmentId: r.department_id ? str(r.department_id) : null, status: r.status as CrewAssignment["status"], shiftStart: str(r.shift_start), shiftEnd: str(r.shift_end), roleIds: rolesByCrew.filter((role) => str(role.event_id) === eventId && str(role.member_id) === memberId).map((role) => str(role.role_id)) }; }),
    activity: table("activity").map((r) => ({ id: str(r.id), eventId: r.event_id ? str(r.event_id) : undefined, actor: str(r.actor), action: str(r.action), target: str(r.target), time: str(r.time_label) })),
    schedule: table("event_schedule").map((r) => ({ id: str(r.id), eventId: str(r.event_id), name: str(r.name), startTime: str(r.start_time), duration: num(r.duration), memberId: r.member_id ? str(r.member_id) : null, departmentId: r.department_id ? str(r.department_id) : null, status: r.status as ScheduleItem["status"], notes: str(r.notes), position: num(r.position) })),
    cues: [...table("cues")].sort((a, b) => num(a.position) - num(b.position)).map((r) => ({ id: str(r.id), cue: str(r.cue), segment: str(r.segment), duration: str(r.duration), status: r.status as "done" | "next" | "queued", owner: str(r.owner), mediaAssetId: r.media_asset_id ? str(r.media_asset_id) : null })),
    mediaAssets: table("media_assets").map((r) => ({ id: str(r.id), name: str(r.name), kind: r.kind as "video" | "image" | "audio" | "document", size: str(r.size), event: str(r.event_name), folderPath: str(r.folder_path), uploader: str(r.uploader), updated: str(r.updated_label), status: r.status as "ready" | "processing" | "missing" | "unsupported" })),
    zones: table("zones").map((r) => ({ id: str(r.id), zone: str(r.zone), checkedIn: num(r.checked_in), capacity: num(r.capacity), status: r.status as "open" | "queued" | "closed" })),
    incidents: table("incidents").map((r) => {
      let history: IncidentHistoryEntry[] = [];
      try {
        const raw = r.history;
        history = (Array.isArray(raw) ? raw : typeof raw === "string" ? JSON.parse(raw) : []) as IncidentHistoryEntry[];
      } catch { /* Keep malformed legacy history empty instead of breaking the whole workspace. */ }
      const reportedAt = str(r.reported_at || r.time_label);
      return {
        id: str(r.id), title: str(r.title), severity: r.severity as "critical" | "high" | "medium" | "low",
        status: r.status as "open" | "investigating" | "resolved", event: str(r.event_name),
        eventId: r.event_id ? str(r.event_id) : null,
        reportedBy: str(r.reported_by), time: str(r.time_label), description: str(r.description),
        assignedTo: r.assigned_to ? str(r.assigned_to) : null, resolution: str(r.resolution),
        reportedAt, createdAt: str(r.created_at || reportedAt), updatedAt: str(r.updated_at || reportedAt),
        resolvedAt: r.resolved_at ? str(r.resolved_at) : null, history,
      };
    }),
    displays: table("displays").map((r) => ({ id: str(r.id), order: num(r.order_no), name: str(r.name), shortName: str(r.short_name), deviceKey: str(r.device_key), connection: r.connection as "connected" | "disconnected", isPrimary: bool(r.is_primary), resolution: str(r.resolution), refresh: num(r.refresh), orientation: r.orientation as "landscape" | "portrait", scale: num(r.scale), pos: { x: num(r.pos_x), y: num(r.pos_y), w: num(r.pos_w), h: num(r.pos_h) }, supportedResolutions: list<string>(r.supported_resolutions), supportedRefreshRates: list<number>(r.supported_refresh_rates), adjustable: bool(r.adjustable), note: str(r.note) })),
  };
}
