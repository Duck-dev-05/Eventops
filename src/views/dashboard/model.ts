import type { CueItem, DisplayDevice, EventItem, IncidentItem, MediaAsset, TaskItem } from "../../data";

/** Views the Dashboard may navigate to (subset of App's View). */
export type ActionTarget = "workspace" | "show-control" | "media" | "display-manager" | "incidents" | "live-ops";

export interface OutputTargets {
  previewId: string | null;
  liveId: string | null;
}

/** Where the app's data comes from. "preview" = running outside the Tauri shell (no database). */
export type DataStatus = "loading" | "ready" | "preview" | "error";

export type CheckStatus = "ok" | "warning" | "critical" | "unknown";
export type ReadinessArea = "Displays" | "Media" | "Audio" | "Application";

/** One measured fact about the production setup. `unknown` means EventOps cannot report it. */
export interface ReadinessCheck {
  id: string;
  area: ReadinessArea;
  title: string;
  detail: string;
  status: CheckStatus;
  recovery?: string;
  action?: { label: string; target: ActionTarget };
}

export interface DashboardInput {
  events: EventItem[];
  tasks: TaskItem[];
  displays: DisplayDevice[];
  output: OutputTargets;
  cues: CueItem[];
  media: MediaAsset[];
  incidents: IncidentItem[];
  dataStatus: DataStatus;
  dataError: string | null;
  now: Date;
}

export interface ProgramItem {
  cue: CueItem;
  /** Planned start (event time + preceding cue durations), null when the event has no valid time. */
  start: string | null;
}

export interface DashboardModel {
  readiness: "ready" | "attention" | "action";
  checks: ReadinessCheck[];
  /** Critical and warning checks, most severe first. */
  alerts: ReadinessCheck[];
  upcomingCount: number;
  activeEvent: { event: EventItem; cuesDone: number; cuesTotal: number; timeline: ProgramItem[] } | null;
  nextEvent: { event: EventItem; daysAway: number; openTasks: TaskItem[] } | null;
  displays: { connected: number; total: number; liveOutput: DisplayDevice | null; liveState: "ready" | "offline" | "unset" };
  tasks: { open: number; overdue: number; high: number; completed: number; focus: TaskItem[] };
  media: { scope: string; total: number; ready: number; processing: number; attention: MediaAsset[] };
  incidents: IncidentItem[];
}

const TASK_WINDOW_DAYS = 7;
const SEVERITY_RANK: Record<IncidentItem["severity"], number> = { critical: 0, high: 1, medium: 2, low: 3 };
const PRIORITY_RANK: Record<TaskItem["priority"], number> = { high: 0, medium: 1, low: 2 };
const CHECK_RANK: Record<CheckStatus, number> = { critical: 0, warning: 1, unknown: 2, ok: 3 };

export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Whole days from `from` to `to` (both yyyy-mm-dd). */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00`) - Date.parse(`${from}T12:00:00`)) / 86_400_000);

/** Parses "mm:ss" or "h:mm:ss" into seconds; unknown durations weigh 1 so they still render. */
export function durationSeconds(s: string): number {
  const parts = s.split(":").map(Number);
  if (parts.length < 2 || parts.some((p) => Number.isNaN(p))) return 1;
  return parts.reduce((acc, p) => acc * 60 + p, 0) || 1;
}

/** "HH:mm" to minutes since midnight, or null when the string is not a clock time. */
const minutesOf = (hhmm: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const clockFromSeconds = (sec: number) => {
  const minutes = Math.floor(sec / 60) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};

/** Pure derivation of Dashboard state from app data. No side effects and no invented values. */
export function buildDashboardModel({
  events,
  tasks,
  displays,
  output,
  cues,
  media,
  incidents,
  dataStatus,
  dataError,
  now,
}: DashboardInput): DashboardModel {
  const today = isoDay(now);
  const windowEnd = isoDay(new Date(now.getTime() + TASK_WINDOW_DAYS * 86_400_000));

  // Displays: only what the database records. Hardware is never probed here.
  const connected = displays.filter((d) => d.connection === "connected");
  const disconnected = displays.filter((d) => d.connection === "disconnected");
  const liveOutput = displays.find((d) => d.id === output.liveId) ?? null;
  const liveState = !liveOutput ? "unset" : liveOutput.connection === "connected" ? "ready" : "offline";

  // Active event = the one marked live. Its scope drives the program and media.
  const live = events.find((e) => e.status === "live") ?? null;
  const base = live ? minutesOf(live.time) : null;
  let offsetSec = 0;
  const timeline: ProgramItem[] = cues.map((cue) => {
    const start = base === null ? null : clockFromSeconds(base * 60 + offsetSec);
    offsetSec += durationSeconds(cue.duration);
    return { cue, start };
  });
  const activeEvent = live
    ? { event: live, cuesDone: cues.filter((c) => c.status === "done").length, cuesTotal: cues.length, timeline }
    : null;

  // Upcoming = planned or draft events that have not happened yet.
  const upcoming = events
    .filter((e) => (e.status === "upcoming" || e.status === "draft") && e.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const next = upcoming[0] ?? null;
  const nextEvent = next
    ? {
        event: next,
        daysAway: daysBetween(today, next.date),
        openTasks: tasks
          .filter((t) => !t.done && t.eventId === next.id)
          .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.due.localeCompare(b.due)),
      }
    : null;

  // Production tasks: open and (due within the window, or high priority). Overdue first.
  const open = tasks.filter((t) => !t.done);
  const overdue = open.filter((t) => t.due && t.due < today);
  const focus = open
    .filter((t) => (t.due && t.due <= windowEnd) || t.priority === "high")
    .sort(
      (a, b) =>
        Number(!(a.due && a.due < today)) - Number(!(b.due && b.due < today)) ||
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        (a.due || "9999").localeCompare(b.due || "9999"),
    );

  // Media scope: the live event when there is one, otherwise everything.
  const scoped = live ? media.filter((m) => m.event === live.name) : media;
  const scopeName = live ? live.name : "All events";
  const mediaAttention = scoped.filter((m) => m.status === "missing" || m.status === "unsupported");
  const audio = scoped.filter((m) => m.kind === "audio");
  const audioAttention = audio.filter((m) => m.status === "missing" || m.status === "unsupported");

  const checks: ReadinessCheck[] = [];

  // Displays
  if (displays.length === 0) {
    checks.push({
      id: "display-none",
      area: "Displays",
      title: "No displays recorded",
      detail: "Live output cannot be set until a display is recorded.",
      status: "warning",
      recovery: "Refresh display detection in Display Manager.",
      action: { label: "Open Display Manager", target: "display-manager" },
    });
  } else {
    if (liveState === "ready")
      checks.push({ id: "live-output", area: "Displays", title: "Live output ready", detail: liveOutput!.shortName, status: "ok" });
    if (liveState === "unset")
      checks.push({
        id: "live-output",
        area: "Displays",
        title: "No live output selected",
        detail: "The audience output has no display target.",
        status: "warning",
        recovery: "Choose the audience output in Display Manager.",
        action: { label: "Open Display Manager", target: "display-manager" },
      });
    if (liveState === "offline")
      checks.push({
        id: "live-output",
        area: "Displays",
        title: "Live output disconnected",
        detail: `${liveOutput!.shortName} is not connected.`,
        status: "critical",
        recovery: "Reconnect the display or choose another output. Content stays on preview until then.",
        action: { label: "Open Display Manager", target: "display-manager" },
      });
    const otherDisconnected = disconnected.filter((d) => d.id !== output.liveId);
    checks.push(
      otherDisconnected.length
        ? {
            id: "display-connections",
            area: "Displays",
            title: `${otherDisconnected.length} display${otherDisconnected.length > 1 ? "s" : ""} disconnected`,
            detail: otherDisconnected.map((d) => d.shortName).join(", "),
            status: "warning",
            recovery: "Reconnect them, or remove them from the layout in Display Manager.",
            action: { label: "Review displays", target: "display-manager" },
          }
        : {
            id: "display-connections",
            area: "Displays",
            title: "Displays connected",
            detail: `${connected.length} of ${displays.length} recorded`,
            status: "ok",
          },
    );
  }

  // Media
  if (scoped.length === 0) {
    checks.push({ id: "media", area: "Media", title: "No media imported", detail: scopeName, status: "unknown" });
  } else if (mediaAttention.length) {
    checks.push({
      id: "media",
      area: "Media",
      title: `${mediaAttention.length} file${mediaAttention.length > 1 ? "s" : ""} need attention`,
      detail: mediaAttention.map((m) => `${m.name} (${m.status})`).join(", "),
      status: "warning",
      recovery: "Re-import missing files or convert unsupported formats in Media Center.",
      action: { label: "Open Media Center", target: "media" },
    });
  } else {
    const ready = scoped.filter((m) => m.status === "ready").length;
    const processing = scoped.filter((m) => m.status === "processing").length;
    checks.push({
      id: "media",
      area: "Media",
      title: "Media ready",
      detail: `${ready}/${scoped.length} ready${processing ? ` · ${processing} processing` : ""}`,
      status: "ok",
    });
  }

  // Audio: file readiness is known; output devices are not reported by the app.
  if (audio.length === 0) {
    checks.push({ id: "audio-files", area: "Audio", title: "No audio imported", detail: scopeName, status: "unknown" });
  } else if (audioAttention.length) {
    checks.push({
      id: "audio-files",
      area: "Audio",
      title: `${audioAttention.length} audio file${audioAttention.length > 1 ? "s" : ""} need attention`,
      detail: audioAttention.map((m) => m.name).join(", "),
      status: "warning",
      recovery: "Re-import the audio files in Media Center before the show.",
      action: { label: "Open Media Center", target: "media" },
    });
  } else {
    checks.push({
      id: "audio-files",
      area: "Audio",
      title: "Audio files ready",
      detail: `${audio.length} file${audio.length > 1 ? "s" : ""}`,
      status: "ok",
    });
  }
  checks.push({
    id: "audio-devices",
    area: "Audio",
    title: "Output devices",
    detail: "Not reported. EventOps does not detect audio devices yet.",
    status: "unknown",
  });

  // Application
  if (dataStatus === "loading")
    checks.push({ id: "data", area: "Application", title: "Loading workspace data", detail: "Reading the local database…", status: "unknown" });
  else if (dataStatus === "ready")
    checks.push({ id: "data", area: "Application", title: "Local database connected", detail: "Changes are saved on this device.", status: "ok" });
  else if (dataStatus === "preview")
    checks.push({
      id: "data",
      area: "Application",
      title: "Browser preview",
      detail: "Not connected to the local database. Changes stay in memory.",
      status: "unknown",
    });
  else
    checks.push({
      id: "data",
      area: "Application",
      title: "Database unavailable",
      detail: dataError ?? "The local database could not be opened.",
      status: "critical",
      recovery: "Restart EventOps. If it keeps failing, check that the data folder is writable.",
    });

  checks.sort((a, b) => CHECK_RANK[a.status] - CHECK_RANK[b.status]);
  const alerts = checks.filter((c) => c.status === "critical" || c.status === "warning");

  const unresolved = incidents
    .filter((i) => i.status !== "resolved")
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  const hasCritical = checks.some((c) => c.status === "critical") || unresolved.some((i) => i.severity === "critical");
  const readiness = hasCritical ? "action" : alerts.length ? "attention" : "ready";

  return {
    readiness,
    checks,
    alerts,
    upcomingCount: upcoming.length,
    activeEvent,
    nextEvent,
    displays: { connected: connected.length, total: displays.length, liveOutput, liveState },
    tasks: {
      open: open.length,
      overdue: overdue.length,
      high: open.filter((t) => t.priority === "high").length,
      completed: tasks.length - open.length,
      focus,
    },
    media: {
      scope: scopeName,
      total: scoped.length,
      ready: scoped.filter((m) => m.status === "ready").length,
      processing: scoped.filter((m) => m.status === "processing").length,
      attention: mediaAttention,
    },
    incidents: unresolved,
  };
}
