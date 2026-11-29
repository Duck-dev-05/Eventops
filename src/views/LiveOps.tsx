import { useState, type FormEvent } from "react";
import { Avatar, Button, Card, CardHeader, EmptyState, Field, Modal, PageHeader, ProgressBar, Select, StatCard, Tag, TextInput } from "../components/ui";
import { IconEdit, IconPlus, IconUsers } from "../components/icons";
import type { CrewAssignment, EventItem, ZoneItem } from "../data";
import { useData } from "../DataContext";
import { crewRows, crewStatusLabel, crewStatusTone, shiftLabel } from "./team/model";
import { isValidZoneCount } from "../services/operations";
import { useTeam } from "./team/store";

/** Confirmed crew whose shift covers now (a crew member with no shift set counts as on duty). */
function onDutyNow(c: CrewAssignment, now: number): boolean {
  if (c.status !== "confirmed") return false;
  if (!c.shiftStart) return true;
  const start = new Date(c.shiftStart).getTime();
  const end = c.shiftEnd ? new Date(c.shiftEnd).getTime() : Infinity;
  return now >= start && now <= end;
}

const zoneLabel: Record<ZoneItem["status"], string> = {
  open: "Open",
  queued: "Queued",
  closed: "Closed",
};

const zoneStatusOptions = [
  { value: "open", label: "Open" },
  { value: "queued", label: "Queued" },
  { value: "closed", label: "Closed" },
];

function ZoneEditor({ zone, onSave, onClose }: { zone: ZoneItem | null; onSave: (zone: ZoneItem) => Promise<boolean>; onClose: () => void }) {
  const [draft, setDraft] = useState<ZoneItem>(zone ?? { id: `zone-${crypto.randomUUID()}`, zone: "", checkedIn: 0, capacity: 0, status: "open" });
  const [checkedInInput, setCheckedInInput] = useState(String(zone?.checkedIn ?? 0));
  const [capacityInput, setCapacityInput] = useState(String(zone?.capacity ?? 0));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const valid = draft.zone.trim() !== "";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || saving) return;
    const checkedIn = Number(checkedInInput);
    const capacity = Number(capacityInput);
    if (!isValidZoneCount(checkedIn, capacity)) {
      setError("Use whole, non-negative counts. Checked-in count cannot exceed a configured capacity.");
      return;
    }
    setSaving(true);
    setError("");
    const ok = await onSave({ ...draft, checkedIn, capacity, zone: draft.zone.trim() });
    setSaving(false);
    if (ok) onClose();
    else setError("Could not save this zone. Please try again.");
  }

  return (
    <Modal title={zone ? "Update zone" : "Add zone"} subtitle="Track manual aggregate counts only; this is not attendee-level admission or ticketing." onClose={onClose}>
      <form className="modal__form" onSubmit={submit}>
        <Field label="Zone name">
          <TextInput value={draft.zone} onChange={(e) => setDraft({ ...draft, zone: e.target.value })} placeholder="e.g. Main hall entrance" autoFocus />
        </Field>
        <Field label="Checked in">
          <TextInput type="number" min={0} step={1} value={checkedInInput} onChange={(e) => setCheckedInInput(e.target.value)} />
        </Field>
        <Field label="Capacity (0 = not tracked)">
          <TextInput type="number" min={0} step={1} value={capacityInput} onChange={(e) => setCapacityInput(e.target.value)} />
        </Field>
        <Field label="Status">
          <Select value={draft.status} options={zoneStatusOptions} onChange={(v) => setDraft({ ...draft, status: v as ZoneItem["status"] })} />
        </Field>
        {error && <p role="alert" className="form-error">{error}</p>}
        <footer className="modal__footer">
          <span />
          <div className="modal__footer-actions">
            <Button variant="ghost" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={!valid || saving}>
              {zone ? "Save" : "Add zone"}
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}

function ZoneRow({ zone, onEdit }: { zone: ZoneItem; onEdit: () => void }) {
  const fill = zone.capacity ? zone.checkedIn / zone.capacity : 0;
  return (
    <tr>
      <td>
        <span className="cell-event__name">{zone.zone}</span>
      </td>
      <td>
        <span className="cell-date">{zone.checkedIn.toLocaleString()}</span>
      </td>
      <td>
        <span className="cell-date">{zone.capacity.toLocaleString()}</span>
      </td>
      <td className="col-progress">
        <div className="cell-progress">
          <ProgressBar value={fill} tone={fill > 0.9 ? "success" : "accent"} />
          <span className="cell-progress__label">{Math.round(fill * 100)}%</span>
        </div>
      </td>
      <td>
        <span className={`badge badge--${zone.status === "open" ? "success" : zone.status === "queued" ? "warning" : "completed"}`}>
          {zoneLabel[zone.status]}
        </span>
      </td>
      <td className="col-actions">
        <button className="btn btn--ghost" onClick={onEdit} aria-label={`Update ${zone.zone}`}>
          <IconEdit size={14} />
        </button>
      </td>
    </tr>
  );
}

function CrewOnDuty({ events }: { events: EventItem[] }) {
  const { crew, members, departments, roles } = useTeam();
  const live = events.find((e) => e.status === "live");
  if (!live) {
    return (
      <Card>
        <CardHeader title="Crew on duty" subtitle="Shows the crew for the event that is live now" />
        <EmptyState icon={<IconUsers size={22} />} title="No event is live" hint="When an event goes live, its crew on duty will appear here." />
      </Card>
    );
  }
  const rows = crewRows(live.id, crew, members, departments, roles);
  const now = Date.now();
  const onDuty = rows.filter((r) => onDutyNow(r.crew, now)).length;

  return (
    <Card>
      <CardHeader title="Crew on duty" subtitle={`${live.name} · ${onDuty} of ${rows.length} on duty now`} />
      {rows.length === 0 ? (
        <EmptyState icon={<IconUsers size={22} />} title="No crew on this event" hint="Add people in Event Workspace → Team." />
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Person</th>
              <th>Department</th>
              <th>Roles</th>
              <th>Working time</th>
              <th>Now</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const on = onDutyNow(r.crew, now);
              return (
                <tr key={r.member.id}>
                  <td>
                    <span className="person">
                      <Avatar name={r.member.name} size="sm" />
                      <span className="person__name">{r.member.name}</span>
                    </span>
                  </td>
                  <td>{r.department?.name ?? <span className="muted-text">None</span>}</td>
                  <td className="tag-list">
                    {r.roles.length ? r.roles.map((x) => <Tag key={x.id}>{x.name}</Tag>) : <span className="muted-text">No role</span>}
                  </td>
                  <td>
                    <span className="cell-date">{shiftLabel(r.crew.shiftStart, r.crew.shiftEnd)}</span>
                  </td>
                  <td>
                    <span className={`badge badge--${on ? "success" : crewStatusTone[r.crew.status] === "danger" ? "danger" : "completed"}`}>
                      {on ? "On duty" : r.crew.status === "confirmed" ? "Off shift" : crewStatusLabel[r.crew.status]}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export function LiveOps({ events, onSaveZone }: { events: EventItem[]; onSaveZone: (zone: ZoneItem) => Promise<boolean> }) {
  const { zones } = useData();
  const [editing, setEditing] = useState<ZoneItem | "new" | null>(null);
  const checkedIn = zones.reduce((s, z) => s + z.checkedIn, 0);
  const capacity = zones.reduce((s, z) => s + z.capacity, 0);
  const atCapacity = zones.filter((z) => z.capacity > 0 && z.checkedIn / z.capacity > 0.9).length;
  const openZones = zones.filter((z) => z.status === "open").length;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Operations"
        title="Live Operations"
        subtitle="Zone occupancy and check-in"
      />

      <div className="stat-grid">
        <StatCard label="Checked in" value={checkedIn.toLocaleString()} hint={`of ${capacity.toLocaleString()} capacity`} />
        <StatCard label="Occupancy" value={`${capacity ? Math.round((checkedIn / capacity) * 100) : 0}%`} hint="across all zones" />
        <StatCard label="Open zones" value={String(openZones)} hint={`of ${zones.length} zones`} />
        <StatCard label="Zones at capacity" value={String(atCapacity)} hint="Zones above 90% occupancy" />
      </div>

      <CrewOnDuty events={events} />

      <Card>
        <CardHeader
          title="Venue zones"
          subtitle="Live occupancy across all areas"
          action={
            <Button variant="secondary" onClick={() => setEditing("new")}>
              <IconPlus size={14} />
              Add zone
            </Button>
          }
        />
        {zones.length === 0 ? (
          <EmptyState
            icon={<IconUsers size={22} />}
            title="No zones yet"
            hint="Add the venue areas you are tracking to record check-ins."
          />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Zone</th>
                <th className="col-num">Checked in</th>
                <th className="col-num">Capacity</th>
                <th className="col-progress">Occupancy</th>
                <th>Status</th>
                <th className="col-actions" />
              </tr>
            </thead>
            <tbody>
              {zones.map((z) => (
                <ZoneRow key={z.id} zone={z} onEdit={() => setEditing(z)} />
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {editing && <ZoneEditor zone={editing === "new" ? null : editing} onSave={onSaveZone} onClose={() => setEditing(null)} />}
    </div>
  );
}
