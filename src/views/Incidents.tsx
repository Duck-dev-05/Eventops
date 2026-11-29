import { useMemo, useState, type FormEvent } from "react";
import { type IncidentItem, type IncidentSeverity, type IncidentStatus } from "../data";
import { useData } from "../DataContext";
import { Button, Card, ChipGroup, EmptyState, Field, Modal, PageHeader, Select, SearchInput, Tag, TextInput } from "../components/ui";
import { IconAlert, IconPlus } from "../components/icons";

type StatusFilter = "all" | IncidentStatus;

const severityLabel: Record<IncidentItem["severity"], string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

const statusLabel: Record<IncidentStatus, string> = {
  open: "Open",
  investigating: "Investigating",
  resolved: "Resolved",
};

const severityOptions = (Object.keys(severityLabel) as IncidentSeverity[]).map((value) => ({ value, label: severityLabel[value] }));
const statusOptions = (Object.keys(statusLabel) as IncidentStatus[]).map((value) => ({ value, label: statusLabel[value] }));

function ReportIncident({ events, reporter, onSave, onClose }: { events: string[]; reporter: string; onSave: (incident: IncidentItem) => Promise<boolean>; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState<IncidentSeverity>("high");
  const [event, setEvent] = useState(events[0] ?? "");
  const [saving, setSaving] = useState(false);
  const valid = title.trim() !== "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    const ok = await onSave({
      id: `inc-${crypto.randomUUID()}`,
      title: title.trim(),
      severity,
      status: "open",
      event,
      reportedBy: reporter,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }),
    });
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <Modal title="Report incident" subtitle="Log it now; status can be updated from the table." onClose={onClose}>
      <form className="modal__form" onSubmit={submit}>
        <Field label="What happened">
          <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Projector lost signal in Hall B" autoFocus />
        </Field>
        <Field label="Severity">
          <Select value={severity} options={severityOptions} onChange={(v) => setSeverity(v as IncidentSeverity)} />
        </Field>
        <Field label="Event">
          <Select value={event} onChange={setEvent} options={[{ value: "", label: "No event" }, ...events.map((name) => ({ value: name, label: name }))]} />
        </Field>
        <footer className="modal__footer">
          <span />
          <div className="modal__footer-actions">
            <Button variant="ghost" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={!valid || saving}>
              Report incident
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}

export function Incidents({ reporter, onSave }: { reporter: string; onSave: (incident: IncidentItem) => Promise<boolean> }) {
  const { incidents, events } = useData();
  const [status, setStatus] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [reporting, setReporting] = useState(false);

  const counts = useMemo(() => {
    const c: Record<StatusFilter, number> = { all: incidents.length, open: 0, investigating: 0, resolved: 0 };
    for (const i of incidents) c[i.status]++;
    return c;
  }, [incidents]);

  const visible = incidents.filter((i) => {
    if (status !== "all" && i.status !== status) return false;
    const q = query.trim().toLowerCase();
    return !q || i.title.toLowerCase().includes(q) || i.event.toLowerCase().includes(q);
  });

  return (
    <div className="page">
      <PageHeader
        eyebrow="Operations"
        title="Incident Management"
        subtitle={`${counts.open + counts.investigating} active incidents · ${counts.resolved} resolved`}
        actions={
          <Button variant="primary" onClick={() => setReporting(true)}>
            <IconPlus size={15} />
            Report incident
          </Button>
        }
      />

      <Card className="table-card">
        <div className="table-toolbar">
          <ChipGroup<StatusFilter>
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", label: "All", count: counts.all },
              { value: "open", label: "Open", count: counts.open },
              { value: "investigating", label: "Investigating", count: counts.investigating },
              { value: "resolved", label: "Resolved", count: counts.resolved },
            ]}
          />
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search incidents…"
            className="table-toolbar__search"
          />
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon={<IconAlert size={22} />}
            title="No incidents match your filters"
            hint={incidents.length === 0 ? "Report an incident to start the log." : "Try another filter or search."}
            action={incidents.length === 0 ? <Button variant="primary" onClick={() => setReporting(true)}><IconPlus size={14} />Report incident</Button> : undefined}
          />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Incident</th>
                <th>Severity</th>
                <th>Status</th>
                <th>Reported by</th>
                <th className="col-actions table-th--left">When</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((i) => (
                <tr key={i.id}>
                  <td>
                    <div className="cell-event">
                      <span className="cell-event__name">{i.title}</span>
                      <span className="cell-event__meta">{i.event}</span>
                    </div>
                  </td>
                  <td>
                    <Tag
                      tone={i.severity === "critical" || i.severity === "high" ? "high" : i.severity === "medium" ? "medium" : "low"}
                    >
                      {severityLabel[i.severity]}
                    </Tag>
                  </td>
                  <td>
                    <Select
                      value={i.status}
                      options={statusOptions}
                      onChange={(v) => void onSave({ ...i, status: v as IncidentStatus })}
                    />
                  </td>
                  <td>
                    <span className="cell-date">{i.reportedBy}</span>
                  </td>
                  <td className="col-actions">
                    <span className="cell-date" style={{ textAlign: "left" }}>
                      {i.time}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {reporting && <ReportIncident events={events.map((e) => e.name)} reporter={reporter} onSave={onSave} onClose={() => setReporting(false)} />}
    </div>
  );
}
