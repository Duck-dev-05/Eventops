import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import "./styles/app.css";
import "./styles/shell.css";
import "./styles/sidebar.css";
import "./styles/dashboard.css";
import "./styles/views.css";
import "./styles/production.css";
import { DataContext, emptySnapshot } from "./DataContext";
import {
  deleteScheduleRecord,
  deleteTaskRecord,
  deleteMediaRecord,
  loadDatabase,
  advanceCueRecord,
  logActivityRecord,
  saveCueRecord,
  saveCueStatusRecord,
  saveEventRecord,
  saveIncidentRecord,
  saveMediaRecord,
  saveScheduleRecord,
  swapScheduleRecords,
  saveTaskRecord,
  saveZoneRecord,
  type DatabaseSnapshot,
} from "./services/db";
import {
  type CueItem,
  type CueStatus,
  type DisplayDevice,
  type EventItem,
  type TaskItem,
  type ScheduleItem,
  type ActivityItem,
} from "./data";
import { type DataStatus, type OutputTargets } from "./views/dashboard/model"
import { planCueAdvance, swappedScheduleItems } from "./services/operations";
import { Dashboard } from "./views/Dashboard";
import { Workspace, type WorkspaceTab } from "./views/Workspace";
import { NewEvent } from "./views/NewEvent";
import { EventDetail } from "./views/EventDetail";
import { TeamContext, useTeamStore } from "./views/team/store";
import { ShowControl } from "./views/ShowControl";
import { AudienceOutput } from "./views/AudienceOutput";
import { isAudienceWindowOpen, openAudienceWindow, publishAudienceState } from "./services/audience";
import { MediaCenter } from "./views/MediaCenter";
import { LiveOps } from "./views/LiveOps";
import { Incidents } from "./views/Incidents";
import { DisplayManager } from "./views/DisplayManager";
import { Settings } from "./views/Settings";
import { Login } from "./views/Login";
import { getCloudSession, getSession, signOut, type Session } from "./services/auth";
import { cloudConfigured, initializeCloudOAuth } from "./services/supabase";
import { detectNativeDisplays } from "./services/displays";
import { subscribeCloudSnapshot } from "./services/cloud-db";
import { deleteCloudMediaBlob, loadMediaBlob, uploadMediaBlob } from "./services/mediaFiles";
import { ProfileMenu } from "./components/ProfileMenu";
import { StartupUpdateNotice } from "./components/StartupUpdateNotice";
import { LogoMark } from "./components/Logo";
import { CommandPalette, type CommandItem } from "./components/CommandPalette";
import {
  IconActivity,
  IconAlert,
  IconBell,
  IconCalendar,
  IconCheck,
  IconClock,
  IconDashboard,
  IconMedia,
  IconMonitor,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconSliders,
  IconTasks,
  type IconProps,
} from "./components/icons";

type View =
  | "dashboard"
  | "workspace"
  | "new-event"
  | "event-detail"
  | "show-control"
  | "media"
  | "live-ops"
  | "incidents"
  | "display-manager"
  | "settings";

interface NavItemDef {
  id: View;
  label: string;
  icon: ComponentType<IconProps>;
}

const navGroups: { label: string; items: NavItemDef[] }[] = [
  {
    label: "Overview",
    items: [{ id: "dashboard", label: "Dashboard", icon: IconDashboard }],
  },
  {
    label: "Planning",
    items: [{ id: "workspace", label: "Event Workspace", icon: IconCalendar }],
  },
  {
    label: "Production",
    items: [
      { id: "show-control", label: "Show Control", icon: IconSliders },
      { id: "media", label: "Media Center", icon: IconMedia },
    ],
  },
  {
    label: "Operations",
    items: [
      { id: "live-ops", label: "Live Ops", icon: IconActivity },
      { id: "incidents", label: "Incidents", icon: IconAlert },
      { id: "display-manager", label: "Displays", icon: IconMonitor },
    ],
  },
  {
    label: "Workspace",
    items: [{ id: "settings", label: "Settings", icon: IconSettings }],
  },
];

const allViews: NavItemDef[] = navGroups.flatMap((group) => group.items);

const DATA_STATUS_LABEL: Record<DataStatus, string> = {
  loading: cloudConfigured ? "Connecting cloud" : "Connecting",
  ready: cloudConfigured ? "Cloud DB linked" : "Local SQLite",
  preview: "Preview data",
  error: "Sync offline",
};

/** Left sidebar (navigation, live status, profile) and the top bar of the content column. */
function AppChrome({
  view,
  eventName,
  onNavigate,
  onOpenPalette,
  onNewEvent,
  onOpenAlerts,
  onOpenLive,
  alerts,
  openTasks,
  activeIncidents,
  liveEvent,
  dataStatus,
  clock,
  session,
  onSignOut,
}: {
  view: View;
  eventName?: string;
  onNavigate: (v: View) => void;
  onOpenPalette: () => void;
  onNewEvent: () => void;
  onOpenAlerts: () => void;
  onOpenLive: () => void;
  alerts: number;
  openTasks: number;
  activeIncidents: number;
  liveEvent?: EventItem;
  dataStatus: DataStatus;
  clock: Date;
  session: Session;
  onSignOut: () => void;
}) {
  const activeNav = view === "event-detail" ? "workspace" : view;
  const currentLabel = navGroups.flatMap((g) => g.items).find((item) => item.id === activeNav)?.label ?? "Dashboard";

  return (
    <>
      <aside className="sidebar">
        <button type="button" className="sidebar__brand" onClick={() => onNavigate("dashboard")}>
          <span className="brand-mark">
            <LogoMark size={30} />
          </span>
          <span className="brand-stack">
            <span className="brand-name">EventOps</span>
            <span className="brand-sub">Studio OS</span>
          </span>
        </button>

        <button type="button" className="sidebar__search" onClick={onOpenPalette}>
          <IconSearch size={14} />
          <span>Search</span>
          <kbd>Ctrl K</kbd>
        </button>

        <nav className="sidebar__nav" aria-label="Primary">
          {navGroups.map((group) => (
            <div className="sidebar__group" key={group.label}>
              <span className="sidebar__group-label">{group.label}</span>
              {group.items.map((item) => {
                const NavIcon = item.icon;
                const isActive = activeNav === item.id;
                const badge =
                  item.id === "workspace" && openTasks > 0
                    ? openTasks
                    : item.id === "incidents" && activeIncidents > 0
                      ? activeIncidents
                      : null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`sidebar__item ${isActive ? "sidebar__item--active" : ""}`}
                    onClick={() => onNavigate(item.id)}
                    aria-current={isActive ? "page" : undefined}
                    title={item.label}
                  >
                    <NavIcon size={16} />
                    <span className="sidebar__label">{item.label}</span>
                    {badge !== null && (
                      <span className={`sidebar__badge ${item.id === "incidents" ? "sidebar__badge--warn" : ""}`}>{badge}</span>
                    )}
                    {item.id === "show-control" && liveEvent && <span className="pulse-dot" aria-hidden />}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar__foot">
          <span className="sidebar__status" aria-label={DATA_STATUS_LABEL[dataStatus]}>
            <span className={`telemetry-dot ${dataStatus === "ready" ? "telemetry-dot--live" : dataStatus === "error" ? "telemetry-dot--warn" : ""}`} />
            {DATA_STATUS_LABEL[dataStatus]}
          </span>
          <button
            type="button"
            className={`sidebar__live ${liveEvent ? "sidebar__live--on" : ""}`}
            onClick={onOpenLive}
            title={liveEvent ? `Live: ${liveEvent.name}` : "No event on air"}
          >
            <span className={`pulse-dot ${liveEvent ? "" : "pulse-dot--muted"}`} />
            <span className="sidebar__live-text">
              <strong>{liveEvent ? "On air" : "Standby"}</strong>
              <span>{liveEvent?.name ?? "No live event"}</span>
            </span>
          </button>

          <ProfileMenu session={session} onOpenSettings={() => onNavigate("settings")} onSignOut={onSignOut} />
        </div>
      </aside>

      <header className="topbar">
        <div className="topbar__crumbs">
          {view === "event-detail" && eventName ? (
            <>
              <span>Event</span>
              <span aria-hidden>/</span>
              <strong>{eventName}</strong>
            </>
          ) : (
            <strong>{currentLabel}</strong>
          )}
        </div>

        <div className="topbar__actions">
          <span className="telemetry-chip" aria-label="Workspace status">
            <span
              className={`telemetry-dot ${
                dataStatus === "ready" ? "telemetry-dot--live" : dataStatus === "error" ? "telemetry-dot--warn" : ""
              }`}
            />
            {DATA_STATUS_LABEL[dataStatus]}
          </span>
          <span className="telemetry-clock">
            {clock.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>

          <button
            type="button"
            className="icon-btn"
            onClick={onOpenAlerts}
            aria-label={alerts > 0 ? `Overdue tasks, ${alerts} open` : "Overdue tasks"}
            title={alerts > 0 ? `${alerts} overdue task${alerts === 1 ? "" : "s"}` : "No overdue tasks"}
          >
            <IconBell size={17} />
            {alerts > 0 && <span className="icon-btn__dot" />}
          </button>


          <button type="button" className="btn btn--primary" onClick={onNewEvent} aria-label="Create a new event">
            <IconPlus size={14} />
            New event
          </button>
        </div>
      </header>
    </>
  );
}

/** Put an item back where it was removed, unless it is already present. */
function restoreAt<T extends { id: string }>(items: T[], index: number, item: T): T[] {
  if (items.some((entry) => entry.id === item.id)) return items;
  const next = [...items];
  next.splice(Math.min(Math.max(index, 0), next.length), 0, item);
  return next;
}

function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onDone, 3200);
    return () => window.clearTimeout(t);
  }, [onDone]);
  return (
    <div className="toast" role="status">
      <span className="toast__icon">
        <IconCheck size={13} />
      </span>
      {message}
    </div>
  );
}

/** Replaces the item with the same id, or appends it when it is new. */
function upsertById<T extends { id: string }>(list: T[], item: T): T[] {
  return list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];
}

/** Default operator preview (primary) and live output (first connected secondary). */
function outputFor(displays: DisplayDevice[]): OutputTargets {
  return {
    previewId: displays.find((d) => d.isPrimary)?.id ?? null,
    liveId: displays.find((d) => d.connection === "connected" && !d.isPrimary)?.id ?? null,
  };
}

function MainApp() {
  const [db, setDb] = useState<DatabaseSnapshot>(emptySnapshot);
  const [view, setView] = useState<View>("dashboard");
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>("events");
  const [openEventId, setOpenEventId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [eventList, setEventList] = useState<EventItem[]>(emptySnapshot.events);
  const [taskList, setTaskList] = useState<TaskItem[]>(emptySnapshot.tasks);
  const [scheduleList, setScheduleList] = useState<ScheduleItem[]>(emptySnapshot.schedule);
  const [activityList, setActivityList] = useState<ActivityItem[]>(emptySnapshot.activity);
  const [newEventReturn, setNewEventReturn] = useState<View>("dashboard");
  const [eventReturn, setEventReturn] = useState<View>("workspace");
  const [toast, setToast] = useState<string | null>(null);
  const [undoLabel, setUndoLabel] = useState<string | null>(null);
  const pendingDelete = useRef<{ commit: () => Promise<void>; restore: () => void; timer: number } | null>(null);

  async function flushPendingDelete() {
    const pending = pendingDelete.current;
    if (!pending) return;
    pendingDelete.current = null;
    window.clearTimeout(pending.timer);
    setUndoLabel(null);
    try {
      await pending.commit();
    } catch (err) {
      console.error(err);
      pending.restore();
      setToast(`Could not delete the item. ${String(err)}`);
    }
  }

  function stageDelete(label: string, remove: () => void, restore: () => void, commit: () => Promise<void>) {
    void flushPendingDelete();
    remove();
    const timer = window.setTimeout(() => void flushPendingDelete(), 6000);
    pendingDelete.current = { commit, restore, timer };
    setUndoLabel(label);
  }

  function undoDelete() {
    const pending = pendingDelete.current;
    if (!pending) return;
    pendingDelete.current = null;
    window.clearTimeout(pending.timer);
    pending.restore();
    setUndoLabel(null);
  }

  const [displayList, setDisplayList] = useState<DisplayDevice[]>(emptySnapshot.displays);
  const [output, setOutput] = useState<OutputTargets>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("eventops.output") ?? "null") as OutputTargets | null;
      if (stored && typeof stored === "object") return { previewId: stored.previewId ?? null, liveId: stored.liveId ?? null };
    } catch {
      // Ignore a corrupt value and fall back to the defaults.
    }
    return outputFor(emptySnapshot.displays);
  });
  const [cueRun, setCueRun] = useState<CueItem[]>(emptySnapshot.cues);
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [audienceDisplayId, setAudienceDisplayId] = useState(() => localStorage.getItem("eventops.audience-display"));
  const [session, setSession] = useState<Session | null>(getSession);
  const [authLoading, setAuthLoading] = useState(cloudConfigured);
  const [dataStatus, setDataStatus] = useState<DataStatus>("loading");
  const [dataError, setDataError] = useState<string | null>(null);
  const [syncNonce, setSyncNonce] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const open = await isAudienceWindowOpen();
        if (active) setAudienceOpen(open);
      } catch {
        if (active) setAudienceOpen(false);
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);


  useEffect(() => {
    localStorage.setItem("eventops.output", JSON.stringify(output));
  }, [output]);

  function signOutNow() {
    signOut();
    setSession(null);
    setOpenEventId(null);
    setDb(emptySnapshot);
    setEventList(emptySnapshot.events);
    setTaskList(emptySnapshot.tasks);
    setScheduleList(emptySnapshot.schedule);
    setActivityList(emptySnapshot.activity);
    setCueRun(emptySnapshot.cues);
    setDataError(null);
    setDataStatus("loading");
  }

  const refreshDisplays = useCallback(async () => {
    const detected = await detectNativeDisplays();
    setDisplayList(detected);
    setOutput((current) => {
      const defaults = outputFor(detected);
      return {
        previewId: detected.some((display) => display.id === current.previewId && display.connection === "connected") ? current.previewId : defaults.previewId,
        liveId: detected.some((display) => display.id === current.liveId && display.connection === "connected") ? current.liveId : defaults.liveId,
      };
    });
    return detected;
  }, []);

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    void refreshDisplays().catch(() => undefined);
  }, [refreshDisplays]);

  function navigate(next: View) {
    setView(next);
    if (next === "workspace") setWorkspaceTab("events");
  }

  function openNewEvent() {
    setNewEventReturn(view);
    setView("new-event");
  }

  function openEvent(id: string) {
    setOpenEventId(id);
    setEventReturn(view);
    setView("event-detail");
  }

  async function advanceCue(): Promise<boolean> {
    const plan = planCueAdvance(cueRun);
    if (!plan) return false;
    const { currentCue, nextCue, cues: advancedCues } = plan;
    try {
      await advanceCueRecord(currentCue.id, nextCue?.id ?? null);
      setCueRun(advancedCues);
      setDb((prev) => ({ ...prev, cues: advancedCues }));
      const asset = db.mediaAssets.find((item) => item.id === currentCue.mediaAssetId);
      try {
        await publishAudienceState({
          mediaId: asset?.status === "ready" ? asset.id : null,
          name: asset?.name ?? `Standby · ${currentCue.cue}`,
          kind: asset?.status === "ready" ? asset.kind : null,
        });
      } catch (err) {
        console.error("Could not update audience output", err);
        setToast("The rundown advanced, but the audience output did not update. Check the output window.");
      }
      return true;
    } catch (err) {
      console.error("Could not advance show cue", err);
      setToast(`Could not advance the rundown. ${String(err)}`);
      return false;
    }
  }

  async function saveCue(next: CueItem): Promise<boolean> {
    const index = cueRun.findIndex((cue) => cue.id === next.id);
    const position = index >= 0 ? index : cueRun.length;
    const demoted = next.status === "next" ? cueRun.filter((cue) => cue.status === "next" && cue.id !== next.id) : [];
    try {
      for (const cue of demoted) await saveCueStatusRecord(cue.id, "queued");
      await saveCueRecord(next, position);
      const apply = (list: CueItem[]) => upsertById(
        list.map((cue) => (demoted.some((d) => d.id === cue.id) ? { ...cue, status: "queued" as CueStatus } : cue)),
        next,
      );
      setCueRun(apply);
      setDb((prev) => ({ ...prev, cues: apply(prev.cues) }));
      return true;
    } catch (err) {
      console.error("Could not save show cue", err);
      setToast(`Could not save the cue. ${String(err)}`);
      return false;
    }
  }

  async function moveCue(id: string, toIndex: number): Promise<boolean> {
    const from = cueRun.findIndex((cue) => cue.id === id);
    if (from < 0 || cueRun[from].status !== "queued") return false;
    const rest = cueRun.filter((cue) => cue.id !== id);
    const floor = rest.reduce((last, cue, i) => (cue.status === "queued" ? last : i + 1), 0);
    const at = Math.min(Math.max(toIndex, floor), rest.length);
    const ordered = [...rest.slice(0, at), cueRun[from], ...rest.slice(at)];
    const changed = ordered.filter((cue, i) => cueRun[i]?.id !== cue.id || cueRun.indexOf(cue) !== i);
    try {
      for (const cue of changed) await saveCueRecord(cue, ordered.indexOf(cue));
      setCueRun(ordered);
      setDb((prev) => ({ ...prev, cues: ordered }));
      return true;
    } catch (err) {
      console.error("Could not reorder show cues", err);
      setToast(`Could not reorder the rundown. ${String(err)}`);
      return false;
    }
  }

  async function saveRecord<K extends "zones" | "incidents" | "mediaAssets">(
    key: K,
    item: DatabaseSnapshot[K][number],
    save: (item: never) => Promise<void>,
    label: string,
  ): Promise<boolean> {
    try {
      await save(item as never);
      setDb((prev) => ({ ...prev, [key]: upsertById(prev[key] as typeof item[], item) } as DatabaseSnapshot));
      return true;
    } catch (err) {
      console.error(`Could not save ${label}`, err);
      setToast(`Could not save ${label}. ${String(err)}`);
      return false;
    }
  }

  async function deleteMediaAsset(id: string): Promise<boolean> {
    const affectedCues = db.cues.filter((cue) => cue.mediaAssetId === id);
    const liveCue = affectedCues.find((cue) => cue.status === "next");
    let localBlob: Blob | null = null;
    try {
      // Read a rollback copy first; if the cloud read fails, keep both the binary and metadata untouched.
      localBlob = await loadMediaBlob(id);
      // Delete the remote bytes before metadata so a failed storage request never leaves a broken cloud record.
      await deleteCloudMediaBlob(id);
      // The database delete is authoritative and atomically clears cue references (SQLite transaction / cloud RPC).
      await deleteMediaRecord(id);
      setDb((prev) => ({
        ...prev,
        mediaAssets: prev.mediaAssets.filter((asset) => asset.id !== id),
        cues: prev.cues.map((cue) => cue.mediaAssetId === id ? { ...cue, mediaAssetId: null } : cue),
      }));
      setCueRun((prev) => prev.map((cue) => cue.mediaAssetId === id ? { ...cue, mediaAssetId: null } : cue));
      if (liveCue) {
        try {
          await publishAudienceState({ mediaId: null, name: `Standby · ${liveCue.cue}`, kind: null });
        } catch (err) {
          console.error("Could not clear deleted media from audience output", err);
          setToast("Media asset deleted, but audience output did not update. Check the output window.");
          return true;
        }
      }
      setToast("Media asset deleted");
      return true;
    } catch (err) {
      if (localBlob) await uploadMediaBlob(id, localBlob).catch((restoreError) => console.error("Could not restore cloud media after failed deletion", restoreError));
      console.error("Could not delete media asset", err);
      setToast(`Could not delete the media asset. ${String(err)}`);
      return false;
    }
  }

  async function createEvent(ev: EventItem): Promise<boolean> {
    try {
      await saveEventRecord(ev);
    } catch (err) {
      console.error(err);
      setToast(`Could not save the event. ${String(err)}`);
      return false;
    }
    setEventList((list) => [ev, ...list]);
    void logActivity(ev.id, "created event", ev.name);
    setView("workspace");
    setWorkspaceTab("events");
    setToast(`“${ev.name}” created as a draft`);
    return true;
  }

  async function logActivity(eventId: string, action: string, target: string) {
    const item: ActivityItem = {
      id: `activity-${crypto.randomUUID()}`,
      eventId,
      actor: session?.name ?? "You",
      action,
      target,
      time: new Date().toISOString(),
    };
    setActivityList((items) => [item, ...items]);
    try {
      await logActivityRecord(item);
    } catch (err) {
      console.error(err);
      setToast(`Activity could not be saved. ${String(err)}`);
    }
  }

  async function saveTask(next: TaskItem, action?: "created" | "updated") {
    const previous = taskList.find((task) => task.id === next.id);
    try {
      await saveTaskRecord(next);
      setTaskList((items) => previous ? items.map((task) => task.id === next.id ? next : task) : [next, ...items]);
      await logActivity(next.eventId, action ?? (previous ? "updated" : "created"), next.title);
      return true;
    } catch (err) {
      console.error(err);
      setToast(`Could not save the task. ${String(err)}`);
      return false;
    }
  }

  async function removeTask(task: TaskItem) {
    const index = taskList.findIndex((item) => item.id === task.id);
    stageDelete(
      `Task “${task.title}” deleted`,
      () => setTaskList((items) => items.filter((item) => item.id !== task.id)),
      () => setTaskList((items) => restoreAt(items, index, task)),
      async () => {
        await deleteTaskRecord(task.id);
        await logActivity(task.eventId, "deleted", task.title);
      },
    );
  }

  async function swapSchedule(eventId: string, first: ScheduleItem, second: ScheduleItem): Promise<boolean> {
    const updatedItems = swappedScheduleItems(scheduleList, eventId, first, second);
    if (!updatedItems) return false;
    try {
      await swapScheduleRecords(eventId, first.id, second.id);
      setScheduleList((items) => {
        const firstCurrent = items.find((item) => item.id === first.id);
        const secondCurrent = items.find((item) => item.id === second.id);
        if (!firstCurrent || !secondCurrent) return items;
        const alreadyApplied = firstCurrent.startTime === second.startTime && firstCurrent.position === second.position
          && secondCurrent.startTime === first.startTime && secondCurrent.position === first.position;
        if (alreadyApplied) return items; // Realtime may have delivered the committed swap already.
        const unchanged = firstCurrent.startTime === first.startTime && firstCurrent.position === first.position
          && secondCurrent.startTime === second.startTime && secondCurrent.position === second.position;
        return unchanged ? swappedScheduleItems(items, eventId, first, second) ?? items : items;
      });
      await logActivity(eventId, "reordered program schedule", `${first.name} / ${second.name}`);
      return true;
    } catch (err) {
      console.error("Could not reorder the schedule", err);
      setToast(`Could not reorder the schedule. ${String(err)}`);
      return false;
    }
  }

  async function saveSchedule(item: ScheduleItem, action?: "created" | "updated") {
    try {
      await saveScheduleRecord(item);
      setScheduleList((items) => items.some((entry) => entry.id === item.id) ? items.map((entry) => entry.id === item.id ? item : entry) : [...items, item]);
      await logActivity(item.eventId, action ?? "updated", item.name);
      return true;
    } catch (err) {
      console.error(err);
      setToast(`Could not save the schedule item. ${String(err)}`);
      return false;
    }
  }

  async function removeSchedule(item: ScheduleItem) {
    const index = scheduleList.findIndex((entry) => entry.id === item.id);
    stageDelete(
      `“${item.name}” removed from schedule`,
      () => setScheduleList((items) => items.filter((entry) => entry.id !== item.id)),
      () => setScheduleList((items) => restoreAt(items, index, item)),
      async () => {
        await deleteScheduleRecord(item.id);
        await logActivity(item.eventId, "removed from schedule", item.name);
      },
    );
  }

  async function updateEvent(event: EventItem) {
    try {
      await saveEventRecord(event);
      setEventList((items) => items.map((item) => item.id === event.id ? event : item));
      await logActivity(event.id, "updated event details", event.name);
      setToast("Event details saved");
      return true;
    } catch (err) {
      console.error(err);
      setToast(`Could not save event details. ${String(err)}`);
      return false;
    }
  }

  function updateTask(next: TaskItem) {
    const prev = taskList.find((t) => t.id === next.id);
    setTaskList((list) => list.map((t) => (t.id === next.id ? next : t)));
    saveTaskRecord(next).then(() => {
      if (!prev) return;
      if (prev.done !== next.done) void logActivity(next.eventId, next.done ? "completed task" : "reopened task", next.title);
      else if (prev.memberId !== next.memberId || prev.departmentId !== next.departmentId) void logActivity(next.eventId, "changed task assignment", next.title);
      else if (prev.progress !== next.progress) void logActivity(next.eventId, `changed task status to ${next.progress.replace("_", " ")}`, next.title);
    }).catch((err) => {
      console.error(err);
      if (prev) setTaskList((list) => list.map((t) => (t.id === prev.id ? prev : t)));
      setToast(`Could not save the task. ${String(err)}`);
    });
  }

  function toggleTask(id: string) {
    const t = taskList.find((x) => x.id === id);
    if (t) updateTask({ ...t, done: !t.done, progress: t.done ? "todo" : "done" });
  }

  const team = useTeamStore(db, setToast, (fn) => setTaskList((list) => list.map(fn)), (eventId, action, target) => void logActivity(eventId, action, target));
  const eventsWithTaskProgress = eventList.map((event) => {
    const eventTasks = taskList.filter((task) => task.eventId === event.id);
    return { ...event, tasksTotal: eventTasks.length, tasksDone: eventTasks.filter((task) => task.done || task.progress === "done").length };
  });

  const liveEvent = eventList.find((event) => event.status === "live");
  // Same rule as the dashboard's "Next event": upcoming or draft events from today on.
  const openTaskCount = taskList.filter((task) => !task.done).length;
  const overdueCount = taskList.filter((task) => !task.done && new Date(task.due).getTime() < Date.now()).length;
  const activeIncidentCount = db.incidents.filter((i) => i.status !== "resolved").length;

  const commands: CommandItem[] = [
    ...allViews.map((entry) => {
      const EntryIcon = entry.icon;
      return {
        id: `nav-${entry.id}`,
        label: entry.label,
        group: "Navigate",
        icon: <EntryIcon size={14} />,
        hint: view === entry.id ? "Current" : "Open",
        run: () => navigate(entry.id),
      };
    }),
    ...eventList.map((event) => ({
      id: `event-${event.id}`,
      label: event.name,
      group: "Events",
      icon: <IconCalendar size={14} />,
      meta: `${event.venue} · ${event.date}`,
      hint: event.status,
      keywords: `${event.city} ${event.owner}`,
      run: () => openEvent(event.id),
    })),
    ...cueRun.map((cue) => ({
      id: `cue-${cue.id}`,
      label: `${cue.cue} · ${cue.segment}`,
      group: "Cues",
      icon: <IconClock size={14} />,
      meta: `${cue.duration} · ${cue.owner}`,
      hint: cue.status,
      run: () => navigate("show-control"),
    })),
    ...taskList.filter((task) => !task.done).map((task) => ({
      id: `task-${task.id}`,
      label: task.title,
      group: "Open tasks",
      icon: <IconTasks size={14} />,
      meta: `${task.priority} priority · due ${task.due}`,
      hint: "Tasks",
      run: () => {
        setWorkspaceTab("tasks");
        navigate("workspace");
      },
    })),
    {
      id: "action-new-event",
      label: "Create a new event",
      group: "Actions",
      icon: <IconPlus size={14} />,
      hint: "Action",
      run: openNewEvent,
    },
    {
      id: "action-refresh-displays",
      label: "Refresh connected displays",
      group: "Actions",
      icon: <IconRefresh size={14} />,
      hint: "Action",
      run: () => {
        void refreshDisplays();
        setToast("Display list refreshed");
      },
    },
  ];

  useEffect(() => {
    if (!cloudConfigured) return;
    let active = true;
    let stopOAuth: (() => void) | undefined;
    initializeCloudOAuth((err) => {
      console.error("Google sign-in callback failed", err);
      if (active) setDataError(String(err));
    }, (current) => {
      if (active) setSession(current);
    }).then((stop) => {
      if (active) stopOAuth = stop;
      else stop();
    }).catch((err) => {
      console.error("Could not initialize Google sign-in callback", err);
      if (active) setDataError(String(err));
    });
    getCloudSession().then((current) => {
      if (active) setSession(current);
    }).catch((err) => {
      console.error("Could not restore Supabase session", err);
      if (active) setDataError(String(err));
    }).finally(() => {
      if (active) setAuthLoading(false);
    });
    return () => { active = false; stopOAuth?.(); };
  }, []);

  useEffect(() => {
    if (cloudConfigured && (authLoading || !session)) return;
    let active = true;
    let unsubscribeCloud: (() => void) | undefined;
    const applySnapshot = (snap: DatabaseSnapshot | null) => {
      if (!active) return;
      if (!snap) {
        setDataStatus("preview");
        return;
      }
      setDataStatus("ready");
      setDb(snap);
      setEventList(snap.events);
      setTaskList(snap.tasks);
      setScheduleList(snap.schedule);
      setActivityList(snap.activity);
      const cues = [...snap.cues];
      if (cues.length && !cues.some((cue) => cue.status === "next")) {
        const firstQueued = cues.find((cue) => cue.status === "queued");
        if (firstQueued) {
          firstQueued.status = "next";
          void saveCueStatusRecord(firstQueued.id, "next").catch((err) => {
            console.error("Could not prepare the first cue", err);
            if (active) setToast(`Could not prepare the rundown. ${String(err)}`);
          });
        }
      }
      setCueRun(cues);
    };
    setDataStatus("loading");
    setDataError(null);
    loadDatabase()
      .then((snap) => {
        if (!active) return;
        applySnapshot(snap);
        if (cloudConfigured && snap) {
          unsubscribeCloud = subscribeCloudSnapshot((cloudSnap) => {
            if (active) applySnapshot(cloudSnap as DatabaseSnapshot);
          }, (err) => {
            console.error("Supabase Realtime update failed", err);
            if (active) setDataError(String(err));
          });
        }
      })
      .catch((err) => {
        console.error("Could not load the EventOps database", err);
        if (!active) return;
        setDataStatus("error");
        setDataError(String(err));
      });
    return () => {
      active = false;
      unsubscribeCloud?.();
    };
  }, [session, authLoading, syncNonce]);

  if (authLoading) return <div className="auth"><p role="status">Connecting to your EventOps cloud workspace…</p></div>;
  if (session?.requiresPasswordSetup) return <Login invitationSetup onSignedIn={setSession} />;
  if (!session) return <Login onSignedIn={setSession} />;

  return (
    <div className="shell">
      <AppChrome
        view={view}
        eventName={view === "event-detail" ? eventList.find((e) => e.id === openEventId)?.name : undefined}
        onNavigate={navigate}
        onOpenPalette={() => setPaletteOpen(true)}
        onNewEvent={openNewEvent}
        onOpenAlerts={() => {
          setWorkspaceTab("tasks");
          navigate("workspace");
        }}
        onOpenLive={() => navigate(liveEvent ? "show-control" : "workspace")}
        alerts={overdueCount}
        openTasks={openTaskCount}
        activeIncidents={activeIncidentCount}
        liveEvent={liveEvent}
        dataStatus={dataStatus}
        clock={clock}
        session={session}
        onSignOut={signOutNow}
      />

      <DataContext.Provider value={db}>
        <TeamContext.Provider value={team}>
          <div className="shell__body">
            <main className="shell__main">
              {view === "dashboard" && (
                <Dashboard
                  userName={session.name}
                  events={eventsWithTaskProgress}
                  tasks={taskList}
                  displays={displayList}
                  output={output}
                  cues={cueRun}
                  dataStatus={dataStatus}
                  dataError={dataError}
                  onNavigate={navigate}
                  onOpenEvent={openEvent}
                  onToggleTask={toggleTask}
                  onCreateEvent={openNewEvent}
                />
              )}
              {view === "workspace" && (
                <Workspace
                  tab={workspaceTab}
                  openEventId={openEventId}
                  onOpenEvent={openEvent}
                  onTabChange={setWorkspaceTab}
                  data={eventsWithTaskProgress}
                  taskData={taskList}
                  onUpdateTask={updateTask}
                  search={search}
                  onSearch={setSearch}
                  onNewEvent={openNewEvent}
                />
              )}
              {view === "new-event" && (
                <NewEvent owner={session.name} onCancel={() => setView(newEventReturn)} onCreate={createEvent} />
              )}
              {view === "event-detail" && openEventId && eventList.some((e) => e.id === openEventId) && (
                <EventDetail
                  key={openEventId}
                  event={eventsWithTaskProgress.find((e) => e.id === openEventId)!}
                  tasks={taskList.filter((t) => t.eventId === openEventId)}
                  onBack={() => setView(eventReturn)}
                  onUpdateTask={updateTask}
                  onSaveTask={saveTask}
                  onDeleteTask={removeTask}
                  schedule={scheduleList.filter((item) => item.eventId === openEventId)}
                  onSaveSchedule={saveSchedule}
                  onSwapSchedule={swapSchedule}
                  onDeleteSchedule={removeSchedule}
                  activity={activityList.filter((item) => item.eventId === openEventId)}
                  onUpdateEvent={updateEvent}
                  actor={session.name}
                  onLogActivity={logActivity}
                />
              )}
              {view === "show-control" && (
                <ShowControl
                  cues={cueRun}
                  onGo={advanceCue}
                  onSaveCue={saveCue}
                  onMoveCue={moveCue}
                  audienceOffline={!audienceOpen || audienceDisplayId !== output.liveId || !displayList.some((display) => display.id === output.liveId && display.connection === "connected")}
                />
              )}
              {view === "media" && (
                <MediaCenter uploader={session.name} onSave={(item) => saveRecord("mediaAssets", item, saveMediaRecord, "the media asset")} onDelete={deleteMediaAsset} />
              )}
              {view === "live-ops" && (
                <LiveOps events={eventList} onSaveZone={(item) => saveRecord("zones", item, saveZoneRecord, "the zone")} />
              )}
              {view === "incidents" && (
                <Incidents reporter={session.name} onSave={async (item) => {
                  const previous = db.incidents.find((incident) => incident.id === item.id);
                  const saved = await saveRecord("incidents", item, saveIncidentRecord, "the incident");
                  const eventId = item.eventId ?? previous?.eventId;
                  if (saved && eventId) await logActivity(eventId, previous ? "updated incident" : "reported incident", item.title);
                  return saved;
                }} />
              )}
              {view === "display-manager" && (
                <DisplayManager
                  displays={displayList}
                  output={output}
                  setOutput={setOutput}
                  onRefreshDisplays={refreshDisplays}
                  onOpenAudience={async (display) => {
                    await openAudienceWindow(display);
                    setAudienceOpen(true);
                    setAudienceDisplayId(display.id);
                    localStorage.setItem("eventops.audience-display", display.id);
                    await publishAudienceState({ mediaId: null, name: "Audience output ready", kind: null });
                    setToast(`Audience output opened on ${display.name}`);
                  }}
                />
              )}
              {view === "settings" && (
                <Settings
                  dataStatus={dataStatus}
                  dataError={dataError}
                  onSyncDatabase={() => {
                    setSyncNonce((n) => n + 1);
                    setToast("Syncing database…");
                  }}
                />
              )}
            </main>

          </div>
        </TeamContext.Provider>
      </DataContext.Provider>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={commands} />

      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
      {undoLabel && (
        <div className="toast toast--undo" role="status">
          <span>{undoLabel}</span>
          <button type="button" onClick={undoDelete}>Undo</button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  if (new URLSearchParams(window.location.search).has("audience")) return <AudienceOutput />;
  return <>
    <MainApp />
    <StartupUpdateNotice />
  </>;
}
