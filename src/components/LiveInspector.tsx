import { ProgressBar, Tag } from "./ui";
import { IconX } from "./icons";
import type { CueItem, DisplayDevice, EventItem, IncidentItem, TaskItem } from "../data";
import type { OutputTargets } from "../views/dashboard/model";

interface LiveInspectorProps {
  open: boolean;
  onClose: () => void;
  liveEvent?: EventItem;
  nextEvent?: EventItem;
  nextCue?: CueItem;
  cues: CueItem[];
  displays: DisplayDevice[];
  output: OutputTargets;
  tasks: TaskItem[];
  incidents: IncidentItem[];
  onNavigateShowControl: () => void;
  onNavigateDisplays: () => void;
  onNavigateIncidents: () => void;
  onOpenEvent: (id: string) => void;
}

/** Right-side live production deck giving producers constant situational awareness from any view. */
export function LiveInspector({
  open,
  onClose,
  liveEvent,
  nextEvent,
  nextCue,
  cues,
  displays,
  output,
  tasks,
  incidents,
  onNavigateShowControl,
  onNavigateDisplays,
  onNavigateIncidents,
  onOpenEvent,
}: LiveInspectorProps) {
  if (!open) return null;

  const doneCues = cues.filter((c) => c.status === "done").length;
  const connectedDisplays = displays.filter((d) => d.connection === "connected");
  const liveDisplay = displays.find((d) => d.id === output.liveId);
  const liveReady = liveDisplay?.connection === "connected";

  const urgentTasks = tasks
    .filter((t) => !t.done && (t.priority === "high" || (t.due && t.due < new Date().toISOString().slice(0, 10))))
    .slice(0, 3);
  const activeIncidents = incidents.filter((i) => i.status !== "resolved").slice(0, 3);

  return (
    <>
      <div className="inspector-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="inspector" aria-label="Live Production Inspector">
        <div className="inspector__head">
          <span className="inspector__title">Production Deck</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close production deck" title="Close">
            <IconX size={15} />
          </button>
        </div>

        <section className={`inspector__section ${liveEvent ? "inspector__section--live" : ""}`}>
          <div className="inspector__section-head">
            <span>{liveEvent ? "On Air Now" : "Next Scheduled"}</span>
            <span className={`badge ${liveEvent ? "badge--live" : "badge--draft"}`}>
              {liveEvent && <span className="badge__dot badge__dot--pulse" />}
              {liveEvent ? "Live" : "Standby"}
            </span>
          </div>

          {liveEvent ? (
            <>
              <div>
                <p className="inspector__event-name">{liveEvent.name}</p>
                <p className="inspector__meta">{liveEvent.venue} · {liveEvent.city}</p>
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "var(--text-secondary)", marginBottom: 6 }}>
                  <span>Rundown progress</span>
                  <span style={{ fontFamily: "var(--font-mono)" }}>{doneCues}/{cues.length}</span>
                </div>
                <ProgressBar value={cues.length ? doneCues / cues.length : 0} tone="success" />
              </div>

              <div className="inspector__cue-box">
                <small>Standby cue</small>
                <strong>{nextCue ? `${nextCue.cue} · ${nextCue.segment}` : "Rundown complete"}</strong>
                {nextCue && <span>{nextCue.duration} · {nextCue.owner}</span>}
              </div>

              <button type="button" className="btn btn--secondary btn--sm" onClick={onNavigateShowControl}>
                Open Show Control
              </button>
            </>
          ) : nextEvent ? (
            <>
              <div>
                <p className="inspector__event-name">{nextEvent.name}</p>
                <p className="inspector__meta">{nextEvent.date} · {nextEvent.venue}</p>
              </div>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => onOpenEvent(nextEvent.id)}>
                Open Event Workspace
              </button>
            </>
          ) : (
            <p className="inspector__empty">No active or upcoming events scheduled.</p>
          )}
        </section>

        <section className="inspector__section">
          <div className="inspector__section-head">
            <span>Signal & Displays</span>
            <button type="button" className="link-btn" onClick={onNavigateDisplays}>
              Manage
            </button>
          </div>
          <div className="inspector__cue-box">
            <small>Audience Output</small>
            <strong>{liveDisplay ? liveDisplay.name : "Not assigned"}</strong>
            <span>
              {liveReady ? `${liveDisplay.resolution} @ ${liveDisplay.refresh} Hz · Ready` : liveDisplay ? "Disconnected" : "Select an audience output"}
            </span>
          </div>
          <p className="inspector__meta">
            {connectedDisplays.length} of {displays.length} displays connected
          </p>
        </section>

        <section className="inspector__section">
          <div className="inspector__section-head">
            <span>Active Incidents</span>
            <button type="button" className="link-btn" onClick={onNavigateIncidents}>
              View all
            </button>
          </div>
          {activeIncidents.length === 0 ? (
            <p className="inspector__empty">No active incidents reported.</p>
          ) : (
            <ul className="inspector__list">
              {activeIncidents.map((inc) => (
                <li key={inc.id}>
                  <button type="button" className="inspector__row" onClick={onNavigateIncidents}>
                    <span className="inspector__row-main">
                      <strong>{inc.title}</strong>
                      <span>{inc.event || "General"} · {inc.time}</span>
                    </span>
                    <Tag tone={inc.severity === "critical" || inc.severity === "high" ? "high" : "medium"}>
                      {inc.severity}
                    </Tag>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="inspector__section">
          <div className="inspector__section-head">
            <span>Priority Tasks</span>
          </div>
          {urgentTasks.length === 0 ? (
            <p className="inspector__empty">No overdue or high-priority tasks.</p>
          ) : (
            <ul className="inspector__list">
              {urgentTasks.map((task) => (
                <li key={task.id}>
                  <button type="button" className="inspector__row" onClick={() => onOpenEvent(task.eventId)}>
                    <span className="inspector__row-main">
                      <strong>{task.title}</strong>
                      <span>{task.due || "No deadline"}</span>
                    </span>
                    <Tag tone={task.priority}>{task.priority}</Tag>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </>
  );
}
