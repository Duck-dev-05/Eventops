import { useMemo, useState, type FormEvent } from "react";
import { type IncidentHistoryEntry, type IncidentItem, type IncidentSeverity, type IncidentStatus } from "../data";
import { useData } from "../DataContext";
import { Button, Card, ChipGroup, EmptyState, Field, Modal, PageHeader, Select, SearchInput, Tag, TextInput } from "../components/ui";
import { IconAlert, IconPlus } from "../components/icons";
import { useTeam } from "./team/store";

type StatusFilter = "all" | IncidentStatus;

const severityLabel: Record<IncidentSeverity, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
const statusLabel: Record<IncidentStatus, string> = { open: "Open", investigating: "Investigating", resolved: "Resolved" };
const severityOptions = (Object.keys(severityLabel) as IncidentSeverity[]).map((value) => ({ value, label: severityLabel[value] }));
const statusOptions = (Object.keys(statusLabel) as IncidentStatus[]).map((value) => ({ value, label: statusLabel[value] }));

function dateLabel(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value || "Time unavailable" : parsed.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function editHistory(previous: IncidentItem | undefined, next: IncidentItem, actor: string, now: string): IncidentHistoryEntry[] {
  if (!previous) return [{ at: now, actor, action: "reported incident" }];
  const changes: string[] = [];
  if (previous.status !== next.status) changes.push(`changed status to ${statusLabel[next.status].toLowerCase()}`);
  if (previous.severity !== next.severity) changes.push(`changed severity to ${severityLabel[next.severity].toLowerCase()}`);
  if (previous.assignedTo !== next.assignedTo) changes.push("changed assignment");
  if (previous.resolution !== next.resolution) changes.push(next.resolution ? "updated resolution notes" : "cleared resolution notes");
  if (previous.title !== next.title || previous.description !== next.description || previous.eventId !== next.eventId) changes.push("updated incident details");
  if (!changes.length) return previous.history ?? [];
  return [...(previous.history ?? []), { at: now, actor, action: changes.join(" · ") }];
}

function IncidentEditor({
  incident,
  actor,
  onSave,
  onClose,
}: {
  incident: IncidentItem | null;
  actor: string;
  onSave: (incident: IncidentItem) => Promise<boolean>;
  onClose: () => void;
}) {
  const { events, crew } = useData();
  const teamStore = useTeam();
  const now = new Date().toISOString();
  const [title, setTitle] = useState(incident?.title ?? "");
  const [description, setDescription] = useState(incident?.description ?? "");
  const [severity, setSeverity] = useState<IncidentSeverity>(incident?.severity ?? "high");
  const [status, setStatus] = useState<IncidentStatus>(incident?.status ?? "open");
  const [eventId, setEventId] = useState(incident?.eventId ?? events.find((event) => event.name === incident?.event)?.id ?? "");
  const [assignedTo, setAssignedTo] = useState(incident?.assignedTo ?? "");
  const [resolution, setResolution] = useState(incident?.resolution ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const eventCrew = crew.filter((assignment) => assignment.eventId === eventId);
  const crewOptions = eventCrew.flatMap((assignment) => {
    const person = teamStore.members.find((member) => member.id === assignment.memberId);
    return person ? [{ value: person.id, label: `${person.name}${assignment.status === "confirmed" ? "" : ` · ${assignment.status}`}` }] : [];
  });
  if (assignedTo && !crewOptions.some((option) => option.value === assignedTo)) {
    const oldAssignee = teamStore.members.find((member) => member.id === assignedTo);
    if (oldAssignee) crewOptions.unshift({ value: assignedTo, label: `${oldAssignee.name} · not assigned to this event` });
  }
  const valid = title.trim().length > 0 && !saving && (status !== "resolved" || resolution.trim().length > 0);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    setSaving(true);
    setError("");
    const previous = incident;
    const reportedAt = previous?.reportedAt || now;
    const next: IncidentItem = {
      id: previous?.id ?? `inc-${crypto.randomUUID()}`,
      title: title.trim(), severity, status,
      eventId: eventId || null,
      event: events.find((item) => item.id === eventId)?.name ?? "",
      reportedBy: previous?.reportedBy ?? actor,
      time: previous?.time ?? dateLabel(now),
      description: description.trim(),
      assignedTo: assignedTo || null,
      resolution: status === "resolved" ? resolution.trim() : "",
      reportedAt,
      createdAt: previous?.createdAt || reportedAt,
      updatedAt: now,
      resolvedAt: status === "resolved" ? previous?.resolvedAt ?? now : null,
      history: editHistory(previous ?? undefined, {
        id: previous?.id ?? "", title: title.trim(), severity, status, event: "", eventId: eventId || null,
        reportedBy: actor, time: "", description: description.trim(), assignedTo: assignedTo || null,
        resolution: status === "resolved" ? resolution.trim() : "", reportedAt, createdAt: reportedAt,
        updatedAt: now, resolvedAt: status === "resolved" ? previous?.resolvedAt ?? now : null, history: previous?.history ?? [],
      }, actor, now),
    };
    const ok = await onSave(next);
    setSaving(false);
    if (ok) onClose();
    else setError("The incident could not be saved. Please try again.");
  }

  const history = incident?.history ?? [];
  return (
    <Modal title={incident ? "Update incident" : "Report incident"} subtitle={incident ? "Keep ownership, response and resolution details current." : "Record the issue and assign an event responder."} onClose={onClose}>
      <form className="modal__form incident-editor" onSubmit={submit}>
        <Field label="Incident">
          <TextInput value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Projector lost signal in Hall B" autoFocus />
        </Field>
        <Field label="What happened"><textarea className="text-area" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Add the impact, location, and any immediate actions taken." /></Field>
        <div className="modal__form-grid">
          <Field label="Severity"><Select value={severity} options={severityOptions} onChange={(value) => setSeverity(value as IncidentSeverity)} /></Field>
          <Field label="Status"><Select value={status} options={statusOptions} onChange={(value) => setStatus(value as IncidentStatus)} /></Field>
          <Field label="Event"><Select value={eventId} onChange={(value) => { setEventId(value); setAssignedTo(""); }} options={[{ value: "", label: "No event" }, ...events.map((event) => ({ value: event.id, label: event.name }))]} /></Field>
          <Field label="Assigned responder"><Select value={assignedTo} onChange={setAssignedTo} options={[{ value: "", label: "Unassigned" }, ...crewOptions]} /></Field>
        </div>
        {status === "resolved" && <Field label="Resolution notes (required)"><textarea className="text-area" rows={3} value={resolution} onChange={(event) => setResolution(event.target.value)} placeholder="What fixed it, and what should the next crew know?" /></Field>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {incident && <section className="incident-history" aria-label="Incident history">
          <h3>Incident history</h3>
          <p className="incident-history__reported">Reported by {incident.reportedBy} · {dateLabel(incident.reportedAt || incident.time)}</p>
          {incident.resolvedAt && <p className="incident-history__reported">Resolved · {dateLabel(incident.resolvedAt)}</p>}
          {history.length ? <ol>{[...history].reverse().map((entry, index) => <li key={`${entry.at}-${index}`}><span><strong>{entry.actor}</strong> {entry.action}</span><time>{dateLabel(entry.at)}</time></li>)}</ol> : <p className="incident-history__reported">No updates have been recorded yet.</p>}
        </section>}
        <footer className="modal__footer modal__footer--end"><div className="modal__footer-actions"><Button variant="ghost" type="button" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={!valid}>{saving ? "Saving…" : incident ? "Save incident" : "Report incident"}</Button></div></footer>
      </form>
    </Modal>
  );
}

export function Incidents({ reporter, onSave }: { reporter: string; onSave: (incident: IncidentItem) => Promise<boolean> }) {
  const { incidents, team, events } = useData();
  const [status, setStatus] = useState<StatusFilter>("all");
  const [eventFilter, setEventFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<IncidentItem | null | false>(false);

  const counts = useMemo(() => {
    const result: Record<StatusFilter, number> = { all: incidents.length, open: 0, investigating: 0, resolved: 0 };
    for (const incident of incidents) result[incident.status]++;
    return result;
  }, [incidents]);
  const visible = incidents.filter((incident) => {
    if (status !== "all" && incident.status !== status) return false;
    if (eventFilter !== "all" && incident.eventId !== eventFilter) return false;
    const search = query.trim().toLowerCase();
    const assignee = team.find((member) => member.id === incident.assignedTo)?.name ?? "";
    return !search || [incident.title, incident.event, incident.description, incident.resolution, assignee].some((value) => value.toLowerCase().includes(search));
  }).sort((a, b) => {
    const severityRank: Record<IncidentSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
    return (a.status === "resolved" ? 1 : 0) - (b.status === "resolved" ? 1 : 0)
      || severityRank[a.severity] - severityRank[b.severity]
      || (b.reportedAt || b.time).localeCompare(a.reportedAt || a.time);
  });

  return (
    <div className="page">
      <PageHeader eyebrow="Operations" title="Incident Management" subtitle={`${counts.open + counts.investigating} active incidents · ${counts.resolved} resolved`} actions={<Button variant="primary" onClick={() => setEditing(null)}><IconPlus size={15} /> Report incident</Button>} />
      <Card className="table-card">
        <div className="table-toolbar">
          <ChipGroup<StatusFilter> value={status} onChange={setStatus} options={[{ value: "all", label: "All", count: counts.all }, { value: "open", label: "Open", count: counts.open }, { value: "investigating", label: "Investigating", count: counts.investigating }, { value: "resolved", label: "Resolved", count: counts.resolved }]} />
          <div className="table-toolbar__right">
            <Select value={eventFilter} onChange={setEventFilter} options={[{ value: "all", label: "All events" }, ...events.map((event) => ({ value: event.id, label: event.name }))]} />
            <SearchInput value={query} onChange={setQuery} placeholder="Search incidents, responders, notes…" className="table-toolbar__search" />
          </div>
        </div>
        {visible.length === 0 ? <EmptyState icon={<IconAlert size={22} />} title="No incidents match your filters" hint={incidents.length === 0 ? "Report an incident to start a timestamped response log." : "Try another filter or search."} action={incidents.length === 0 ? <Button variant="primary" onClick={() => setEditing(null)}><IconPlus size={14} /> Report incident</Button> : undefined} /> : (
          <div className="incident-list">
            {visible.map((incident) => {
              const assignee = team.find((member) => member.id === incident.assignedTo);
              return <button type="button" className={`incident-row incident-row--${incident.severity}`} key={incident.id} onClick={() => setEditing(incident)}>
                <span className={`incident-row__severity incident-row__severity--${incident.severity}`}><Tag tone={incident.severity === "critical" || incident.severity === "high" ? "high" : incident.severity === "medium" ? "medium" : "low"}>{severityLabel[incident.severity]}</Tag></span>
                <span className="incident-row__body"><strong>{incident.title}</strong><span>{incident.event || "No event"}{incident.description ? ` · ${incident.description}` : ""}</span>{incident.status === "resolved" && incident.resolution && <small>Resolution: {incident.resolution}</small>}</span>
                <span className="incident-row__meta"><span className={`incident-row__status incident-row__status--${incident.status}`}>{statusLabel[incident.status]}</span><span>{assignee ? `Assigned: ${assignee.name}` : "Unassigned"}</span><time>{dateLabel(incident.reportedAt || incident.time)}</time></span>
              </button>;
            })}
          </div>
        )}
      </Card>
      {editing !== false && <IncidentEditor incident={editing || null} actor={reporter} onSave={onSave} onClose={() => setEditing(false)} />}
    </div>
  );
}
