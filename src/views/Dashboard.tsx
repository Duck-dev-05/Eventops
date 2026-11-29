import { useEffect, useMemo, useState } from "react";
import type { CueItem, DisplayDevice, EventItem, TaskItem } from "../data";
import { useData } from "../DataContext";
import { IconPlus, IconSliders } from "../components/icons";
import { buildDashboardModel, type ActionTarget, type DataStatus, type OutputTargets } from "./dashboard/model";
import { AlertStrip, KpiStrip, ProgramCard, TasksCard } from "./dashboard/sections";

interface DashboardProps {
  userName: string;
  events: EventItem[];
  tasks: TaskItem[];
  displays: DisplayDevice[];
  output: OutputTargets;
  cues: CueItem[];
  dataStatus: DataStatus;
  dataError: string | null;
  onNavigate: (target: ActionTarget) => void;
  onOpenEvent: (id: string) => void;
  onToggleTask: (id: string) => void;
  onCreateEvent: () => void;
}

function greetingFor(hour: number) {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function Dashboard({
  userName,
  events,
  tasks,
  displays,
  output,
  cues,
  dataStatus,
  dataError,
  onNavigate,
  onOpenEvent,
  onToggleTask,
  onCreateEvent,
}: DashboardProps) {
  const { mediaAssets, incidents } = useData();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const model = useMemo(
    () =>
      buildDashboardModel({ events, tasks, displays, output, cues, media: mediaAssets, incidents, dataStatus, dataError, now }),
    [events, tasks, displays, output, cues, mediaAssets, incidents, dataStatus, dataError, now],
  );

  const loading = dataStatus === "loading";
  const firstName = userName.trim().split(/\s+/)[0] || "there";
  const dateLabel = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const timeLabel = now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
  const mode = model.activeEvent ? `On Air: ${model.activeEvent.event.name}` : "Standby: no event is live";
  const health =
    loading
      ? "Loading workspace…"
      : model.readiness === "ready"
        ? "All systems ready"
        : model.readiness === "attention"
          ? `${model.alerts.length} item${model.alerts.length > 1 ? "s" : ""} need attention`
          : "Action required";

  return (
    <div className="dash">
      <header className="dash-header">
        <div className="dash-header__main">
          <p className="dash-header__meta">
            <span>{dateLabel}</span>
            <span aria-hidden>·</span>
            <span>{timeLabel}</span>
          </p>
          <h1 className="dash-header__title">
            {greetingFor(now.getHours())}, <span className="dash-hero__name">{firstName}</span>
          </h1>
          <p className="dash-header__status">
            <span className={`dash-status dash-status--${model.readiness}`} aria-hidden />
            <span>{mode}</span>
            <span className="dash-header__sep" aria-hidden>·</span>
            <span>{health}</span>
          </p>
        </div>
        <div className="dash-header__actions">
          <button type="button" className="btn btn--secondary" onClick={() => onNavigate("show-control")}>
            <IconSliders size={14} />
            Show Control
          </button>
          <button type="button" className="btn btn--primary" onClick={onCreateEvent}>
            <IconPlus size={14} />
            Create event
          </button>
        </div>
      </header>

      {!loading && model.alerts.length > 0 && <AlertStrip alerts={model.alerts} onNavigate={onNavigate} />}

      <KpiStrip model={model} loading={loading} onNavigate={onNavigate} />

      <div className="dash-grid dash-grid--main">
        <ProgramCard
          model={model}
          dataStatus={dataStatus}
          dataError={dataError}
          onNavigate={onNavigate}
          onOpenEvent={onOpenEvent}
          onCreateEvent={onCreateEvent}
        />
        <TasksCard
          model={model}
          events={events}
          now={now}
          onToggle={onToggleTask}
          onOpenEvent={onOpenEvent}
          onNavigate={onNavigate}
        />
      </div>
    </div>
  );
}
