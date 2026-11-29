import { useContext, useState, type FormEvent } from "react";
import type { ActivityItem, EventItem, ScheduleItem, TaskItem } from "../data";
import { formatDate } from "../data";
import { useData } from "../DataContext";
import { Avatar, Button, Card, Field, Modal, ProgressBar, Select, StatusBadge, TextInput } from "../components/ui";
import { IconActivity, IconCalendar, IconCheck, IconClock, IconDoc, IconEdit, IconMapPin, IconTasks, IconUsers } from "../components/icons";
import { TeamContext } from "./team/store";
import { Tasks } from "./Tasks";
import { Team } from "./Team";
import { EventSchedule } from "./EventSchedule";
import { EventFiles } from "./EventFiles";

type DetailTab = "overview" | "tasks" | "team" | "schedule" | "files" | "activity";
interface EventDetailProps {
  event: EventItem;
  tasks: TaskItem[];
  onBack: () => void;
  onUpdateTask: (next: TaskItem) => void;
  onSaveTask: (task: TaskItem, action: "created" | "updated") => Promise<boolean>;
  onDeleteTask: (task: TaskItem) => void;
  schedule: ScheduleItem[];
  onSaveSchedule: (item: ScheduleItem, action?: "created" | "updated") => Promise<boolean>;
  onSwapSchedule: (eventId: string, first: ScheduleItem, second: ScheduleItem) => Promise<boolean>;
  onDeleteSchedule: (item: ScheduleItem) => void;
  activity: ActivityItem[];
  onUpdateEvent: (event: EventItem) => Promise<boolean>;
  actor: string;
  onLogActivity: (eventId: string, action: string, target: string) => Promise<void>;
}

const tabs: { id: DetailTab; label: string; icon: typeof IconCalendar }[] = [
  { id: "overview", label: "Overview", icon: IconCalendar },
  { id: "tasks", label: "Tasks", icon: IconTasks },
  { id: "team", label: "Team", icon: IconUsers },
  { id: "schedule", label: "Schedule", icon: IconClock },
  { id: "files", label: "Files", icon: IconDoc },
  { id: "activity", label: "Activity", icon: IconActivity },
];

function EventEditor({ event, onSave, onClose }: { event: EventItem; onSave: (event: EventItem) => Promise<boolean>; onClose: () => void }) {
  const [name, setName] = useState(event.name);
  const [date, setDate] = useState(event.date);
  const [time, setTime] = useState(event.time);
  const [venue, setVenue] = useState(event.venue);
  const [city, setCity] = useState(event.city);
  const [status, setStatus] = useState<EventItem["status"]>(event.status);
  const [saving, setSaving] = useState(false);
  const valid = name.trim() && date && venue.trim() && city.trim() && !saving;
  async function submit(e: FormEvent) {
    e.preventDefault(); if (!valid) return;
    setSaving(true);
    const ok = await onSave({ ...event, name: name.trim(), date, time, venue: venue.trim(), city: city.trim(), status });
    setSaving(false); if (ok) onClose();
  }
  return <Modal title="Edit event" subtitle="Update the event details used by your crew." onClose={onClose}><form className="modal__form" onSubmit={submit}><Field label="Event name"><TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field><div className="modal__form-grid"><Field label="Date"><TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field><Field label="Start time"><TextInput type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field><Field label="Venue"><TextInput value={venue} onChange={(e) => setVenue(e.target.value)} /></Field><Field label="City"><TextInput value={city} onChange={(e) => setCity(e.target.value)} /></Field></div><Field label="Status"><Select value={status} onChange={(v) => setStatus(v as EventItem["status"])} options={[{ value: "draft", label: "Draft" }, { value: "upcoming", label: "Upcoming" }, { value: "live", label: "Live" }, { value: "completed", label: "Completed" }]} /></Field><footer className="modal__footer modal__footer--end"><div className="modal__footer-actions"><Button variant="ghost" type="button" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={!valid}>{saving ? "Saving…" : "Save event"}</Button></div></footer></form></Modal>;
}

function activityTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function EventDetail(props: EventDetailProps) {
  const { event: ev, tasks, schedule, activity, onUpdateTask, onSaveTask, onDeleteTask, onSaveSchedule, onSwapSchedule, onDeleteSchedule, onUpdateEvent, actor, onLogActivity } = props;
  const [tab, setTab] = useState<DetailTab>("overview");
  const [editEvent, setEditEvent] = useState(false);
  const data = useData();
  const team = useContext(TeamContext);
  const crew = team?.crew.filter((item) => item.eventId === ev.id) ?? [];
  const departments = team?.departments.filter((item) => item.eventId === ev.id) ?? [];
  const member = (id: string) => team?.members.find((item) => item.id === id);
  const openTasks = tasks.filter((task) => task.progress !== "done" && !task.done);
  const completeCount = tasks.filter((task) => task.progress === "done" || task.done).length;
  const progress = tasks.length ? completeCount / tasks.length : 0;
  const dueToday = new Date().toISOString().slice(0, 10);
  const upcoming = [...openTasks].sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999")).slice(0, 5);
  const eventMedia = data.mediaAssets.filter((asset) => asset.event === ev.name);
  const connectedDisplays = data.displays.filter((display) => display.connection === "connected");
  const recentActivity = [...activity].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 8);
  const readiness = [
    { name: "Schedule", detail: schedule.length ? `${schedule.length} program items` : "No program items", ok: schedule.length > 0 },
    { name: "Team assignments", detail: crew.length ? `${crew.length} people assigned` : "No crew assigned", ok: crew.length > 0 },
    { name: "Event resources", detail: eventMedia.length ? `${eventMedia.length} media assets in Media Center` : "No linked media assets", ok: eventMedia.length > 0 },
    { name: "Technical displays", detail: connectedDisplays.length ? `${connectedDisplays.length} connected display${connectedDisplays.length === 1 ? "" : "s"}` : "No connected displays", ok: connectedDisplays.length > 0 },
  ];

  return (
    <div className="page event-detail event-workspace">
      <header className="event-workspace__header">
        <div className="event-workspace__heading">
          <button type="button" className="new-event__back" onClick={props.onBack}><span aria-hidden="true">←</span> All events</button>
          <StatusBadge status={ev.status} />
          <h1 className="page__title">{ev.name}</h1>
          <div className="event-workspace__meta"><span><IconCalendar size={15} /> {formatDate(ev.date)} · {ev.time || "Time not set"}</span><span><IconMapPin size={15} /> {ev.venue}{ev.city ? `, ${ev.city}` : ""}</span></div>
        </div>
        <Button variant="secondary" onClick={() => setEditEvent(true)}><IconEdit size={14} /> Edit event</Button>
      </header>

      <nav className="event-workspace__tabs" aria-label="Event workspace sections" role="tablist">
        {tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" role="tab" aria-selected={tab === id} aria-controls={`event-panel-${id}`} className={`event-workspace__tab ${tab === id ? "is-active" : ""}`} onClick={() => setTab(id)}><Icon size={15} /><span>{label}</span>{id === "tasks" && openTasks.length > 0 && <span className="event-workspace__tab-count">{openTasks.length}</span>}</button>)}
      </nav>

      <div id={`event-panel-${tab}`} role="tabpanel" className="event-workspace__panel">
        {tab === "overview" && <div className="event-overview">
          <section className="event-overview__progress"><div><span className="event-workspace__eyebrow">Preparation progress</span><strong>{tasks.length ? `${Math.round(progress * 100)}%` : "Not started"}</strong><span className="event-overview__progress-copy">{tasks.length ? `${completeCount} of ${tasks.length} tasks completed` : "Create tasks to track event preparation"}</span></div><div className="event-overview__progress-bar">{tasks.length > 0 && <ProgressBar value={progress} tone="success" />}</div><Button variant="secondary" onClick={() => setTab("tasks")}><IconTasks size={14} /> View tasks</Button></section>
          <div className="event-overview__grid">
            <Card className="event-overview__readiness"><header className="event-workspace__section-head"><div><h2>Event readiness</h2><p>Based on the information currently in the workspace.</p></div></header><ul>{readiness.map((item) => <li key={item.name}><span className={`event-readiness__icon ${item.ok ? "is-ready" : ""}`}>{item.ok ? <IconCheck size={14} /> : <span />}</span><span><strong>{item.name}</strong><small>{item.detail}</small></span><span className={`event-readiness__state ${item.ok ? "is-ready" : ""}`}>{item.ok ? "Started" : "Not started"}</span></li>)}</ul></Card>
            <Card className="event-overview__tasks"><header className="event-workspace__section-head"><div><h2>Upcoming tasks</h2><p>{openTasks.length ? "Open work, soonest deadline first." : "Your next preparation steps."}</p></div><button className="link-btn" onClick={() => setTab("tasks")}>All tasks</button></header>{upcoming.length ? <ul className="event-overview__task-list">{upcoming.map((task) => <li key={task.id}><button className="event-overview__task-name" onClick={() => setTab("tasks")}><strong>{task.title}</strong><small>{task.due ? `${task.due < dueToday ? "Overdue · " : "Due "}${formatDate(task.due)}` : "No deadline"} · {task.memberId ? member(task.memberId)?.name ?? "Member unavailable" : task.departmentId ? `${departments.find((d) => d.id === task.departmentId)?.name ?? "Team"} team` : "Unassigned"}</small></button><span className={`event-priority event-priority--${task.priority}`}>{task.priority}</span></li>)}</ul> : <p className="event-workspace__empty-inline">{tasks.length ? "All event tasks are complete." : "No tasks have been added to this event."}</p>}</Card>
            <Card className="event-overview__team"><header className="event-workspace__section-head"><div><h2>Team</h2><p>{crew.length ? `${crew.length} assigned · ${departments.length} departments` : "Crew assigned to this event"}</p></div><button className="link-btn" onClick={() => setTab("team")}>Manage team</button></header>{crew.length ? <ul className="event-overview__team-list">{crew.slice(0, 5).map((assignment) => { const person = member(assignment.memberId); if (!person) return null; const department = departments.find((item) => item.id === assignment.departmentId); return <li key={assignment.memberId}><Avatar name={person.name} size="sm" /><span><strong>{person.name}</strong><small>{department?.name ?? "No department"}</small></span><span className={`event-crew-state event-crew-state--${assignment.status}`}>{assignment.status === "invited" ? "Not confirmed" : assignment.status}</span></li>; })}</ul> : <p className="event-workspace__empty-inline">No crew assigned yet. Open Team to add people. Email invitations are not sent yet.</p>}</Card>
            <Card className="event-overview__activity"><header className="event-workspace__section-head"><div><h2>Recent activity</h2><p>Recent changes to this event.</p></div><button className="link-btn" onClick={() => setTab("activity")}>View all</button></header>{recentActivity.length ? <ul className="event-overview__activity-list">{recentActivity.slice(0, 4).map((entry) => <li key={entry.id}><span className="event-activity__dot" /><span><strong>{entry.actor}</strong> {entry.action} <b>{entry.target}</b><small>{activityTime(entry.time)}</small></span></li>)}</ul> : <p className="event-workspace__empty-inline">Activity will appear here as you update tasks, team, schedule and event details.</p>}</Card>
          </div>
        </div>}
        {tab === "tasks" && <Tasks embedded data={tasks} events={[ev]} onUpdate={onUpdateTask} eventScope={ev} onCreate={onSaveTask} onDelete={onDeleteTask} />}
        {tab === "team" && <Team events={[ev]} tasks={tasks} openEventId={ev.id} />}
        {tab === "schedule" && <EventSchedule event={ev} items={schedule} onSave={onSaveSchedule} onSwap={onSwapSchedule} onDelete={onDeleteSchedule} />}
        {tab === "files" && <EventFiles eventId={ev.id} eventName={ev.name} uploader={actor} onActivity={(action, target) => void onLogActivity(ev.id, action, target)} />}
        {tab === "activity" && <ActivityTimeline activity={activity} />}
      </div>
      {editEvent && <EventEditor event={ev} onSave={onUpdateEvent} onClose={() => setEditEvent(false)} />}
    </div>
  );
}

function ActivityTimeline({ activity }: { activity: ActivityItem[] }) {
  const ordered = [...activity].sort((a, b) => b.time.localeCompare(a.time));
  return <section className="event-activity"><header className="event-workspace__section-head"><div><h2>Activity history</h2><p>Changes and updates recorded for this event.</p></div></header>{ordered.length === 0 ? <div className="event-workspace__empty"><IconActivity size={22} /><strong>No activity yet</strong><p>Updates to this event will appear here with the person and time.</p></div> : <ol className="event-activity__timeline">{ordered.map((entry) => <li key={entry.id}><span className="event-activity__node" /><div><p><strong>{entry.actor}</strong> {entry.action} <b>{entry.target}</b></p><time>{activityTime(entry.time)}</time></div></li>)}</ol>}</section>;
}
