export type EventStatus = "live" | "upcoming" | "draft" | "completed";

export interface EventItem {
  id: string;
  name: string;
  date: string; // ISO yyyy-mm-dd
  time: string;
  venue: string;
  city: string;
  status: EventStatus;
  attendees: number;
  capacity: number;
  owner: string;
  tasksDone: number;
  tasksTotal: number;
}

export type TaskProgress = "todo" | "in_progress" | "done" | "blocked";

export interface TaskItem {
  id: string;
  title: string;
  description?: string;
  eventId: string;
  due: string; // ISO
  priority: "high" | "medium" | "low";
  assignee: string; // initials cache, derived from memberId / departmentId
  done: boolean;
  progress: TaskProgress;
  memberId: string | null;
  departmentId: string | null;
}

/** A person in the shared directory. One record can work many events. */
export interface TeamMember {
  id: string;
  name: string;
  email: string;
  phone: string;
  title: string; // job title, optional
  events: number;
  presence: "online" | "away" | "offline";
}

/** Department of one event (e.g. Production, Logistics). */
export interface Department {
  id: string;
  eventId: string;
  name: string;
  description: string;
  coordinatorId: string | null;
  position: number;
}

/** Customisable role of one event, with its responsibilities. */
export interface TeamRole {
  id: string;
  eventId: string;
  name: string;
  responsibilities: string;
}

export type CrewStatus = "confirmed" | "invited" | "unavailable";

/** A member working one event: department, roles, availability and shift. */
export interface CrewAssignment {
  eventId: string;
  memberId: string;
  departmentId: string | null;
  status: CrewStatus;
  shiftStart: string; // yyyy-mm-ddThh:mm, '' when not set
  shiftEnd: string;
  roleIds: string[];
}

export interface ActivityItem {
  id: string;
  eventId?: string;
  actor: string;
  action: string;
  target: string;
  time: string;
}

export interface ScheduleItem {
  id: string;
  eventId: string;
  name: string;
  startTime: string;
  duration: number;
  memberId: string | null;
  departmentId: string | null;
  status: "todo" | "in_progress" | "ready" | "blocked";
  notes: string;
  position: number;
}

export const events: EventItem[] = [];

export const tasks: TaskItem[] = [];

export const team: TeamMember[] = [];

export const departments: Department[] = [];

export const roles: TeamRole[] = [];

export const crew: CrewAssignment[] = [];

export const activity: ActivityItem[] = [];

export const schedule: ScheduleItem[] = [];

export function formatDate(iso: string): string {
  const d = new Date(iso + "T12:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatDay(iso: string): { day: string; month: string } {
  const d = new Date(iso + "T12:00:00");
  return {
    day: d.toLocaleDateString("en-US", { day: "numeric" }),
    month: d.toLocaleDateString("en-US", { month: "short" }).toUpperCase(),
  };
}

export function initials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/* ---------- Show Control ---------- */

export type CueStatus = "done" | "next" | "queued";

export interface CueItem {
  id: string;
  cue: string;
  segment: string;
  duration: string;
  status: CueStatus;
  owner: string;
  mediaAssetId?: string | null;
}

/* ---------- Media Center ---------- */

export type MediaKind = "video" | "image" | "audio" | "document";

export interface MediaAsset {
  id: string;
  name: string;
  kind: MediaKind;
  size: string;
  event: string;
  /** Relative subfolder inside the event's Media Center folder. */
  folderPath?: string;
  uploader: string;
  updated: string;
  /** Playback readiness */
  status: MediaStatus;
}

export type MediaStatus = "ready" | "processing" | "missing" | "unsupported";

/* ---------- Live Operations ---------- */

export interface ZoneItem {
  id: string;
  zone: string;
  checkedIn: number;
  capacity: number;
  status: "open" | "queued" | "closed";
}

/* ---------- Incident Management ---------- */

export type IncidentSeverity = "critical" | "high" | "medium" | "low";
export type IncidentStatus = "open" | "investigating" | "resolved";

export interface IncidentHistoryEntry {
  at: string;
  actor: string;
  action: string;
}

export interface IncidentItem {
  id: string;
  title: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  event: string;
  eventId: string | null;
  reportedBy: string;
  time: string;
  description: string;
  assignedTo: string | null;
  resolution: string;
  reportedAt: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  history: IncidentHistoryEntry[];
}

/* ---------- Display Manager ---------- */

export type DisplayConnection = "connected" | "disconnected";

export interface DisplayDevice {
  id: string;
  order: number;
  name: string;
  shortName: string;
  deviceKey: string;
  connection: DisplayConnection;
  isPrimary: boolean;
  resolution: string;
  refresh: number;
  orientation: "landscape" | "portrait";
  scale: number;
  /** Arrangement map position, in percent of the virtual desktop */
  pos: { x: number; y: number; w: number; h: number };
  supportedResolutions: string[];
  supportedRefreshRates: number[];
  /** Whether EventOps can actually change settings for this display */
  adjustable: boolean;
  note: string;
}

export const cues: CueItem[] = [];

export const mediaAssets: MediaAsset[] = [];

export const zones: ZoneItem[] = [];

export const incidents: IncidentItem[] = [];

export const displays: DisplayDevice[] = [];
