import { useMemo, useRef, useState, type FormEvent } from "react";
import type { EventItem, ScheduleItem } from "../data";
import { Button, EmptyState, Field, Modal, Select, Tag, TextInput } from "../components/ui";
import { IconCalendar, IconChevronDown, IconClock, IconPlus } from "../components/icons";
import { useTeam } from "./team/store";
import { crewRows, newId } from "./team/model";
import { sanitizeFilenameSegment } from "../services/csv";
import { printElementAsPdf } from "../services/print";

const prepLabels: Record<ScheduleItem["status"], string> = { todo: "To do", in_progress: "In progress", ready: "Ready", blocked: "Blocked" };

function ScheduleEditor({ event, item, position, onSave, onClose }: { event: EventItem; item?: ScheduleItem; position: number; onSave: (item: ScheduleItem, action: "created" | "updated") => Promise<boolean>; onClose: () => void }) {
  const team = useTeam();
  const [name, setName] = useState(item?.name ?? "");
  const [startTime, setStartTime] = useState(item?.startTime ?? "");
  const [duration, setDuration] = useState(String(item?.duration ?? 15));
  const [owner, setOwner] = useState(item?.memberId ? `m:${item.memberId}` : item?.departmentId ? `d:${item.departmentId}` : "");
  const [status, setStatus] = useState<ScheduleItem["status"]>(item?.status ?? "todo");
  const [notes, setNotes] = useState(item?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rows = crewRows(event.id, team.crew, team.members, team.departments, team.roles);
  const owners = [{ value: "", label: "No owner" }, ...rows.map((r) => ({ value: `m:${r.member.id}`, label: r.member.name })), ...team.departments.filter((d) => d.eventId === event.id).map((d) => ({ value: `d:${d.id}`, label: `${d.name} team` }))];
  async function submit(e: FormEvent) {
    e.preventDefault();
    const minutes = Number(duration);
    if (!name.trim() || !startTime || !Number.isFinite(minutes) || minutes < 1) { setError("Add a program name, start time and a duration of at least one minute."); return; }
    setBusy(true); setError("");
    const input: ScheduleItem = { id: item?.id ?? newId("program"), eventId: event.id, name: name.trim(), startTime, duration: minutes, memberId: owner.startsWith("m:") ? owner.slice(2) : null, departmentId: owner.startsWith("d:") ? owner.slice(2) : null, status, notes: notes.trim(), position };
    const ok = await onSave(input, item ? "updated" : "created");
    setBusy(false);
    if (ok) onClose(); else setError("Could not save this program item. Please try again.");
  }
  return <Modal title={item ? "Edit program item" : "Add program item"} subtitle="Prepare the run of show. Live cue execution stays in Show Control." onClose={onClose}><form className="modal__form" onSubmit={submit}><Field label="Program name"><TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Welcome remarks" /></Field><div className="modal__form-grid"><Field label="Start time"><TextInput type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></Field><Field label="Duration (minutes)"><TextInput type="number" min={1} value={duration} onChange={(e) => setDuration(e.target.value)} /></Field><Field label="Responsible person or team"><Select value={owner} onChange={setOwner} options={owners} /></Field><Field label="Preparation status"><Select value={status} onChange={(v) => setStatus(v as ScheduleItem["status"])} options={Object.entries(prepLabels).map(([value, label]) => ({ value, label }))} /></Field></div><Field label="Notes (optional)"><textarea className="text-area" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Brief, dependencies or technical notes" /></Field>{error && <p role="alert" className="form-error">{error}</p>}<footer className="modal__footer modal__footer--end"><div className="modal__footer-actions"><Button variant="ghost" type="button" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={busy}>{busy ? "Saving…" : item ? "Save item" : "Add to schedule"}</Button></div></footer></form></Modal>;
}

export function EventSchedule({ event, items, onSave, onSwap, onDelete }: { event: EventItem; items: ScheduleItem[]; onSave: (item: ScheduleItem, action?: "created" | "updated") => Promise<boolean>; onSwap: (eventId: string, first: ScheduleItem, second: ScheduleItem) => Promise<boolean>; onDelete: (item: ScheduleItem) => void }) {
  const [editing, setEditing] = useState<ScheduleItem | null | false>(false);
  const scheduleRef = useRef<HTMLDivElement>(null);
  const team = useTeam();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const ordered = useMemo(() => [...items].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.position - b.position), [items]);
  const ownerName = (item: ScheduleItem) => item.memberId ? team.members.find((m) => m.id === item.memberId)?.name ?? "Member unavailable" : item.departmentId ? `${team.departments.find((d) => d.id === item.departmentId)?.name ?? "Team unavailable"} team` : "Unassigned";
  // An item clashes when the next item starts before it ends (start + duration).
  const clashIds = useMemo(() => {
    const toMinutes = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
    const ids = new Set<string>();
    ordered.forEach((item, i) => {
      const next = ordered[i + 1];
      if (next && toMinutes(next.startTime) < toMinutes(item.startTime) + item.duration) {
        ids.add(item.id);
        ids.add(next.id);
      }
    });
    return ids;
  }, [ordered]);
  function exportSchedulePdf() {
    if (!scheduleRef.current) return;
    printElementAsPdf(scheduleRef.current, `${sanitizeFilenameSegment(event.name).toLowerCase()}-schedule`);
  }

  // The parent persists the swap in one transaction/RPC before updating local UI state.
  async function swap(a: number, b: number) {
    if (a === b || a < 0 || b < 0 || a >= ordered.length || b >= ordered.length) return;
    await onSwap(event.id, ordered[a], ordered[b]);
  }
  return <section className="event-schedule"><header className="event-workspace__section-head"><div><h2>Program schedule</h2><p>Build a chronological plan. Execute live cues in Show Control.</p></div><div className="page__actions">{ordered.length > 0 && <Button variant="secondary" onClick={exportSchedulePdf}>Export PDF</Button>}<Button variant="primary" onClick={() => setEditing(null)}><IconPlus size={14} /> Add program item</Button></div></header>{ordered.length === 0 ? <EmptyState icon={<IconCalendar size={22} />} title="No program items yet" hint="Add segments to prepare the event run of show. Schedule items are planning references, not live cues." action={<Button variant="primary" onClick={() => setEditing(null)}><IconPlus size={14} /> Add first item</Button>} /> : <div className="schedule-timeline" ref={scheduleRef}><header className="schedule-print-header"><h1>{event.name}</h1><p>{[event.date, event.time, event.venue, event.city].filter(Boolean).join(" · ")}</p><h2>Program schedule</h2></header>{ordered.map((item, index) => <article className={`schedule-item ${clashIds.has(item.id) ? "schedule-item--clash" : ""} ${dropIndex === index && dragIndex !== null && dragIndex !== index ? "schedule-item--drop" : ""}`} key={item.id} draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", item.id); setDragIndex(index); }} onDragOver={(e) => { if (dragIndex === null) return; e.preventDefault(); setDropIndex(index); }} onDragLeave={() => setDropIndex(null)} onDrop={(e) => { e.preventDefault(); if (dragIndex !== null) void swap(dragIndex, index); setDragIndex(null); setDropIndex(null); }} onDragEnd={() => { setDragIndex(null); setDropIndex(null); }}><div className="schedule-item__time"><strong>{item.startTime}</strong><span>{item.duration} min</span></div><div className="schedule-item__rail"><span className="schedule-item__marker" /><span className="schedule-item__line" /></div><div className="schedule-item__body"><div className="schedule-item__heading"><h3>{item.name}</h3>{clashIds.has(item.id) && <Tag tone="high">Overlaps next</Tag>}<Tag tone={item.status === "ready" ? "low" : item.status === "blocked" ? "high" : item.status === "in_progress" ? "medium" : "neutral"}>{prepLabels[item.status]}</Tag></div><p className="schedule-item__meta"><IconClock size={13} /> {ownerName(item)}</p>{item.notes && <p className="schedule-item__notes">{item.notes}</p>}<div className="schedule-item__actions"><Button variant="ghost" onClick={() => void swap(index, index - 1)} disabled={index === 0} aria-label="Move earlier"><IconChevronDown size={14} style={{ transform: "rotate(180deg)" }} /></Button><Button variant="ghost" onClick={() => void swap(index, index + 1)} disabled={index === ordered.length - 1} aria-label="Move later"><IconChevronDown size={14} /></Button><Button variant="ghost" onClick={() => setEditing(item)}>Edit</Button><Button variant="ghost" onClick={() => onDelete(item)}>Remove</Button></div></div></article>)}</div>}{editing !== false && <ScheduleEditor key={editing?.id ?? "new-program"} event={event} item={editing || undefined} position={ordered.length} onSave={onSave} onClose={() => setEditing(false)} />}</section>;
}
