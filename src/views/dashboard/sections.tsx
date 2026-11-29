import { type ReactNode } from "react";
import { formatDay, type Department, type EventItem, type IncidentSeverity, type TaskItem, type TeamMember } from "../../data";
import { useData } from "../../DataContext";
import { Card, CardHeader, EmptyState, ProgressBar, StatusBadge } from "../../components/ui";
import { IconActivity, IconCalendar, IconCheck, IconClock, IconMedia, IconMonitor, IconSliders, IconTasks } from "../../components/icons";
import { daysBetween, isoDay, type ActionTarget, type DashboardModel, type DataStatus, type ReadinessArea, type ReadinessCheck } from "./model";

type Navigate = (target: ActionTarget) => void;
type Tone = "ok" | "warn" | "crit" | "accent" | "neutral";

const TONE_BY_CHECK: Record<ReadinessCheck["status"], Tone> = { ok: "ok", warning: "warn", critical: "crit", unknown: "neutral" };
const LABEL_BY_CHECK: Record<ReadinessCheck["status"], string> = { ok: "OK", warning: "Warning", critical: "Critical", unknown: "Not reported" };
const SEVERITY: Record<IncidentSeverity, { tone: Tone; label: string }> = {
  critical: { tone: "crit", label: "Critical" },
  high: { tone: "warn", label: "High" },
  medium: { tone: "accent", label: "Medium" },
  low: { tone: "neutral", label: "Low" },
};
const AREAS: ReadinessArea[] = ["Displays", "Media", "Audio", "Application"];

/** Relative due label: "Today", "Tomorrow", "2d overdue", or a short date. */
function dueLabel(due: string, now: Date) {
  if (!due) return "No deadline";
  const diff = daysBetween(isoDay(now), due);
  if (diff < 0) return `${-diff}d overdue`;
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return new Date(`${due}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function assigneeName(task: TaskItem, team: TeamMember[], departments: Department[]): string | null {
  const member = task.memberId ? team.find((m) => m.id === task.memberId) : undefined;
  if (member) return member.name;
  const dept = task.departmentId ? departments.find((d) => d.id === task.departmentId) : undefined;
  return dept ? dept.name : null;
}

const Chip = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={`dash-chip dash-chip--${tone}`}>{children}</span>
);

/* ---------- Important alerts (top of the page) ---------- */

export function AlertStrip({ alerts, onNavigate }: { alerts: ReadinessCheck[]; onNavigate: Navigate }) {
  const shown = alerts.slice(0, 3);
  return (
    <section className="dash-alerts" aria-label="Important alerts">
      {shown.map((a) => (
        <div key={a.id} className={`dash-alert dash-alert--${a.status}`}>
          <span className="dash-alert__level">{a.status === "critical" ? "Critical" : "Warning"}</span>
          <div className="dash-alert__body">
            <strong>{a.title}</strong>
            <span>{a.detail}</span>
            {a.recovery && <p>{a.recovery}</p>}
          </div>
          {a.action && (
            <button className="btn btn--secondary" onClick={() => onNavigate(a.action!.target)}>
              {a.action.label}
            </button>
          )}
        </div>
      ))}
      {alerts.length > shown.length && (
        <p className="dash-alerts__more">{alerts.length - shown.length} more in System readiness.</p>
      )}
    </section>
  );
}

/* ---------- Operational summary ---------- */

export function KpiStrip({ model, loading, onNavigate }: { model: DashboardModel; loading: boolean; onNavigate: Navigate }) {
  const { displays, tasks, media, upcomingCount, nextEvent } = model;
  const none = "—";
  const displayTone: Tone = displays.liveState === "ready" ? "ok" : displays.liveState === "offline" ? "crit" : displays.liveState === "unset" && displays.total ? "warn" : "neutral";
  const displaySub =
    displays.total === 0
      ? "None recorded"
      : displays.liveState === "ready"
        ? "Live output ready"
        : displays.liveState === "offline"
          ? "Live output disconnected"
          : "No live output selected";
  const kpis: { id: string; label: string; value: string; sub: string; tone: Tone; icon: ReactNode; target: ActionTarget }[] = [
    {
      id: "upcoming",
      label: "Upcoming events",
      value: loading ? none : String(upcomingCount),
      sub: nextEvent ? `Next: ${nextEvent.event.name}` : "None scheduled",
      tone: "accent",
      icon: <IconCalendar size={16} />,
      target: "workspace",
    },
    {
      id: "tasks",
      label: "Open tasks",
      value: loading ? none : String(tasks.open),
      sub: `${tasks.overdue} overdue · ${tasks.high} high priority`,
      tone: tasks.overdue ? "warn" : "neutral",
      icon: <IconTasks size={16} />,
      target: "workspace",
    },
    {
      id: "displays",
      label: "Displays",
      value: loading || displays.total === 0 ? none : `${displays.connected}/${displays.total}`,
      sub: displaySub,
      tone: displayTone,
      icon: <IconMonitor size={16} />,
      target: "display-manager",
    },
    {
      id: "media",
      label: "Media ready",
      value: loading || media.total === 0 ? none : `${media.ready}/${media.total}`,
      sub: media.total === 0 ? `No media · ${media.scope}` : `${media.processing} processing · ${media.attention.length} need attention`,
      tone: media.attention.length ? "warn" : "neutral",
      icon: <IconMedia size={16} />,
      target: "media",
    },
  ];
  return (
    <section className="dash-kpis" aria-label="Operational summary">
      {kpis.map((k) => (
        <button key={k.id} type="button" className={`dash-kpi dash-kpi--${k.tone}`} onClick={() => onNavigate(k.target)}>
          <span className="dash-kpi__head">
            <span className="dash-kpi__label">{k.label}</span>
            <span className="dash-kpi__icon">{k.icon}</span>
          </span>
          <span className="dash-kpi__value">{k.value}</span>
          <span className="dash-kpi__sub">{k.sub}</span>
        </button>
      ))}
    </section>
  );
}

/* ---------- Upcoming program ---------- */

export function ProgramCard({
  model,
  dataStatus,
  dataError,
  onNavigate,
  onOpenEvent,
  onCreateEvent,
}: {
  model: DashboardModel;
  dataStatus: DataStatus;
  dataError: string | null;
  onNavigate: Navigate;
  onOpenEvent: (id: string) => void;
  onCreateEvent: () => void;
}) {
  if (dataStatus === "loading")
    return (
      <Card className="dash-card dash-card--empty">
        <CardHeader title="Upcoming program" />
        <EmptyState icon={<IconClock size={20} />} title="Loading program" hint="Reading events and cues from the local database." />
      </Card>
    );
  if (dataStatus === "error")
    return (
      <Card className="dash-card dash-card--empty">
        <CardHeader title="Upcoming program" />
        <EmptyState icon={<IconCalendar size={20} />} title="Program unavailable" hint={dataError ?? "Events could not be loaded. See System readiness."} />
      </Card>
    );

  const { activeEvent, nextEvent } = model;
  if (activeEvent) {
    const { event, cuesDone, cuesTotal, timeline } = activeEvent;
    const next = timeline.find((t) => t.cue.status === "next") ?? null;
    const day = formatDay(event.date);
    return (
      <Card className="dash-card dash-card--live">
        <CardHeader
          title={event.name}
          subtitle={`${event.venue} · ${event.city} · ${day.day} ${day.month} · ${event.time}`}
          action={<StatusBadge status={event.status} />}
        />
        {cuesTotal === 0 ? (
          <EmptyState
            icon={<IconSliders size={20} />}
            title="No rundown loaded"
            hint="Cues appear here once Show Control has a rundown."
            action={
              <button className="btn btn--secondary" onClick={() => onNavigate("show-control")}>
                Open Show Control
              </button>
            }
          />
        ) : (
          <>
            <div className="dash-next-cue">
              <div>
                <span className="dash-label">Next cue</span>
                <strong>{next ? next.cue.cue : "Rundown complete"}</strong>
                {next && (
                  <span className="dash-hint">
                    {next.start ?? "No start time"} · {next.cue.segment} · {next.cue.owner}
                  </span>
                )}
              </div>
              <span className="dash-count">
                {cuesDone}/{cuesTotal} cues
              </span>
            </div>
            <ProgressBar value={cuesTotal ? cuesDone / cuesTotal : 0} />
            <ol className="dash-cues">
              {timeline.map(({ cue, start }) => {
                const tone: Tone = cue.status === "done" ? "ok" : cue.status === "next" ? "accent" : "neutral";
                const label = cue.status === "done" ? "Done" : cue.status === "next" ? "Next" : "Queued";
                return (
                  <li key={cue.id} className={`dash-cue dash-cue--${cue.status}`}>
                    <span className="dash-cue__time">{start ?? "—"}</span>
                    <span className="dash-cue__name">
                      {cue.cue}
                      <small>
                        {cue.segment} · {cue.owner}
                      </small>
                    </span>
                    <span className="dash-cue__dur">{cue.duration}</span>
                    <Chip tone={tone}>{label}</Chip>
                  </li>
                );
              })}
            </ol>
          </>
        )}
        <footer className="dash-card__footer">
          <button className="btn btn--secondary" onClick={() => onNavigate("show-control")}>
            Show Control
          </button>
          <button className="btn btn--ghost" onClick={() => onOpenEvent(event.id)}>
            Event Workspace
          </button>
        </footer>
      </Card>
    );
  }

  if (nextEvent) {
    const { event, daysAway, openTasks } = nextEvent;
    const day = formatDay(event.date);
    const when = daysAway === 0 ? "Today" : daysAway === 1 ? "Tomorrow" : `In ${daysAway} days`;
    return (
      <Card className="dash-card">
        <CardHeader title="Next event" subtitle="Standby: no event is live" action={<StatusBadge status={event.status} />} />
        <div className="dash-next">
          <div className="date-block">
            <span className="date-block__day">{day.day}</span>
            <span className="date-block__month">{day.month}</span>
          </div>
          <div>
            <h4 className="dash-next__name">{event.name}</h4>
            <p className="dash-hint">
              {event.venue} · {event.city} · {event.time} · {when}
            </p>
          </div>
        </div>
        <div className="dash-prep">
          <div className="dash-prep__head">
            <span>Preparation</span>
            <span>
              {event.tasksTotal > 0 ? `${event.tasksDone}/${event.tasksTotal} tasks done` : "No tasks added"}
            </span>
          </div>
          <ProgressBar value={event.tasksTotal ? event.tasksDone / event.tasksTotal : 0} />
        </div>
        {openTasks.length ? (
          <ul className="dash-mini-list">
            {openTasks.slice(0, 4).map((t) => (
              <li key={t.id}>
                <span>{t.title}</span>
                <span className={`tag tag--${t.priority}`}>{t.priority}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-hint">No open tasks for this event.</p>
        )}
        <footer className="dash-card__footer">
          <button className="btn btn--secondary" onClick={() => onOpenEvent(event.id)}>
            Event Workspace
          </button>
          <span className="dash-hint">The cue rundown loads in Show Control when the event goes live.</span>
        </footer>
      </Card>
    );
  }

  return (
    <Card className="dash-card dash-card--empty">
      <CardHeader title="Upcoming program" />
      <EmptyState
        icon={<IconCalendar size={20} />}
        title="No events scheduled"
        hint="Create an event to plan its program, tasks and team."
        action={
          <button className="btn btn--primary" onClick={onCreateEvent}>
            Create event
          </button>
        }
      />
    </Card>
  );
}

/* ---------- System readiness ---------- */

export function ReadinessCard({ model, onNavigate }: { model: DashboardModel; onNavigate: Navigate }) {
  const overall = {
    ready: { tone: "ok" as Tone, label: "All clear" },
    attention: { tone: "warn" as Tone, label: "Attention" },
    action: { tone: "crit" as Tone, label: "Action required" },
  }[model.readiness];
  return (
    <Card className="dash-card">
      <CardHeader
        title="System readiness"
        subtitle="Measured from workspace data. “Not reported” means EventOps cannot see it."
        action={<Chip tone={overall.tone}>{overall.label}</Chip>}
      />
      <div className="dash-ready">
        {model.alerts.length > 0 && <p className="dash-ready__note">Items that need action are listed above.</p>}
        {AREAS.map((area) => {
          const rows = model.checks.filter((c) => c.area === area && !model.alerts.includes(c));
          if (rows.length === 0) return null;
          return (
            <section key={area} className="dash-ready__group">
              <h4>{area}</h4>
              {rows.map((c) => (
                <div key={c.id} className={`dash-check dash-check--${c.status}`}>
                  <span className="dash-check__dot" aria-hidden />
                  <div className="dash-check__body">
                    <div className="dash-check__line">
                      <strong>{c.title}</strong>
                      <Chip tone={TONE_BY_CHECK[c.status]}>{LABEL_BY_CHECK[c.status]}</Chip>
                    </div>
                    <span className="dash-hint">{c.detail}</span>
                    {c.recovery && <span className="dash-recovery">{c.recovery}</span>}
                  </div>
                  {c.action && (
                    <button className="link-btn" onClick={() => onNavigate(c.action!.target)}>
                      {c.action.label}
                    </button>
                  )}
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </Card>
  );
}

/* ---------- Production tasks ---------- */

export function TasksCard({
  model,
  events,
  now,
  onToggle,
  onOpenEvent,
  onNavigate,
}: {
  model: DashboardModel;
  events: EventItem[];
  now: Date;
  onToggle: (id: string) => void;
  onOpenEvent: (id: string) => void;
  onNavigate: Navigate;
}) {
  const { team, departments } = useData();
  const { focus, open, overdue } = model.tasks;
  const today = isoDay(now);
  const shown = focus.slice(0, 6);
  return (
    <Card className="dash-card">
      <CardHeader
        title="Production tasks"
        subtitle="Overdue, high priority and due within 7 days"
        action={
          <button className="link-btn" onClick={() => onNavigate("live-ops")}>
            Live operations
          </button>
        }
      />
      {shown.length === 0 ? (
        <EmptyState
          icon={<IconCheck size={20} />}
          title={open ? "Nothing urgent" : "No open tasks"}
          hint={open ? `${open} open task${open > 1 ? "s" : ""} due later.` : "Tasks are added in the Event Workspace."}
        />
      ) : (
        <ul className="dash-tasks">
          {shown.map((t) => {
            const isOverdue = !!t.due && t.due < today;
            const eventName = events.find((e) => e.id === t.eventId)?.name ?? "No event";
            const who = assigneeName(t, team, departments);
            return (
              <li key={t.id} className={`dash-task${isOverdue ? " is-overdue" : ""}${t.done ? " is-done" : ""}`}>
                <button
                  type="button"
                  className="dash-task__check"
                  aria-label={t.done ? `Reopen "${t.title}"` : `Mark "${t.title}" done`}
                  aria-pressed={t.done}
                  onClick={() => onToggle(t.id)}
                >
                  {t.done && <IconCheck size={11} />}
                </button>
                <div className="dash-task__body">
                  <span className="dash-task__title">{t.title}</span>
                  <span className="dash-hint">
                    <button type="button" className="link-btn" onClick={() => onOpenEvent(t.eventId)}>
                      {eventName}
                    </button>{" "}
                    · {who ?? "Unassigned"}
                  </span>
                </div>
                <span className={`tag tag--${t.priority}`}>{t.priority}</span>
                <span className={`dash-task__due${isOverdue ? " is-overdue" : ""}`}>{dueLabel(t.due, now)}</span>
                <Chip tone={t.progress === "blocked" ? "crit" : t.progress === "in_progress" ? "accent" : t.progress === "done" ? "ok" : "neutral"}>
                  {t.progress === "blocked" ? "Blocked" : t.progress === "in_progress" ? "In progress" : t.progress === "done" ? "Completed" : "To do"}
                </Chip>
              </li>
            );
          })}
        </ul>
      )}
      {overdue > 0 && <p className="dash-hint dash-hint--warn">{overdue} overdue task{overdue > 1 ? "s" : ""}.</p>}
    </Card>
  );
}

/* ---------- Recent activity & alerts ---------- */

export function ActivityCard({ model, onNavigate }: { model: DashboardModel; onNavigate: Navigate }) {
  const { activity } = useData();
  const incidents = model.incidents.slice(0, 4);
  const recent = activity.slice(0, 5);
  return (
    <Card className="dash-card">
      <CardHeader
        title="Activity & alerts"
        subtitle="Open incidents first, then recent changes"
        action={
          <button className="link-btn" onClick={() => onNavigate("incidents")}>
            Incident management
          </button>
        }
      />
      {incidents.length === 0 && recent.length === 0 ? (
        <EmptyState icon={<IconActivity size={20} />} title="All clear" hint="No open incidents. Recent changes appear here." />
      ) : null}
      {incidents.length > 0 && (
        <ul className="dash-incidents">
          {incidents.map((i) => (
            <li key={i.id}>
              <button type="button" className={`dash-incident dash-incident--${i.severity}`} onClick={() => onNavigate("incidents")}>
                <Chip tone={SEVERITY[i.severity].tone}>{SEVERITY[i.severity].label}</Chip>
                <span className="dash-incident__body">
                  <strong>{i.title}</strong>
                  <span className="dash-hint">
                    {i.event} · {i.status}
                  </span>
                </span>
                <span className="dash-hint">{i.time}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {recent.length > 0 && (
        <>
          <h4 className="dash-subhead">Recent changes</h4>
          <ul className="dash-timeline">
            {recent.map((a) => (
              <li key={a.id}>
                <span className="dash-timeline__dot" aria-hidden />
                <span className="dash-timeline__text">
                  <strong>{a.actor}</strong> {a.action} {a.target}
                </span>
                <span className="dash-hint">{a.time}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
