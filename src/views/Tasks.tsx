import { useMemo, useState, type FormEvent } from "react";
import { formatDate, type EventItem, type TaskItem, type TaskProgress } from "../data";
import { Button, Card, ChipGroup, EmptyState, Field, Modal, PageHeader, SearchInput, Select, Tag, TextInput } from "../components/ui";
import { IconCheck, IconPlus, IconTasks, IconX } from "../components/icons";
import { assigneeLabel, crewRows, ownerCache, ownerValue, parseOwnerValue } from "./team/model";
import { useTeam } from "./team/store";

type Filter = "all" | "open" | "done" | "unassigned";
type TaskStatus = TaskProgress;
const progressOptions: { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "blocked", label: "Blocked" },
  { value: "done", label: "Completed" },
];

function TaskEditor({ event, task, onSave, onClose }: { event: EventItem; task?: TaskItem; onSave: (task: TaskItem, action: "created" | "updated") => Promise<boolean>; onClose: () => void }) {
  const { members, departments, crew } = useTeam();
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [due, setDue] = useState(task?.due ?? "");
  const [priority, setPriority] = useState<TaskItem["priority"]>(task?.priority ?? "medium");
  const [progress, setProgress] = useState<TaskStatus>(task?.progress ?? (task?.done ? "done" : "todo"));
  const [owner, setOwner] = useState(ownerValue(task?.memberId ?? null, task?.departmentId ?? null));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const crewIds = new Set(crew.filter((item) => item.eventId === event.id).map((item) => item.memberId));
  const owners = [
    { value: "", label: "Unassigned" },
    ...members.filter((m) => crewIds.has(m.id)).map((m) => ({ value: `m:${m.id}`, label: m.name })),
    ...departments.filter((d) => d.eventId === event.id).map((d) => ({ value: `d:${d.id}`, label: `${d.name} team` })),
  ];
  const valid = title.trim().length > 0 && !saving;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    const assigned = parseOwnerValue(owner);
    const input: TaskItem = {
      id: task?.id ?? `task-${crypto.randomUUID()}`,
      eventId: event.id,
      title: title.trim(), description: description.trim(), due,
      priority, progress, done: progress === "done",
      memberId: assigned.memberId, departmentId: assigned.departmentId,
      assignee: ownerCache(assigned.memberId, assigned.departmentId, members, departments),
    };
    setSaving(true);
    setError(null);
    const ok = await onSave(input, task ? "updated" : "created");
    setSaving(false);
    if (ok) onClose(); else setError("The task could not be saved. Try again.");
  }

  return (
    <Modal title={task ? "Edit task" : "Create task"} subtitle={event.name} onClose={onClose}>
      <form className="modal__form" onSubmit={submit}>
        <Field label="Task name"><TextInput autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Confirm stage lighting plot" /></Field>
        <Field label="Description"><textarea className="text-area" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Add context or handoff notes" /></Field>
        <div className="modal__form-grid">
          <Field label="Deadline"><TextInput type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
          <Field label="Priority"><Select value={priority} onChange={(v) => setPriority(v as TaskItem["priority"])} options={[{ value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }]} /></Field>
          <Field label="Status"><Select value={progress} onChange={(v) => setProgress(v as TaskStatus)} options={progressOptions} /></Field>
          <Field label="Assignee"><Select value={owner} onChange={setOwner} options={owners} /></Field>
        </div>
        {!crewIds.size && !departments.some((d) => d.eventId === event.id) && <p className="form-hint">Add event team members or departments in the Team tab to assign this task.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="modal__footer modal__footer--end"><div className="modal__footer-actions"><Button variant="ghost" type="button" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={!valid}>{saving ? "Saving…" : task ? "Save task" : "Create task"}</Button></div></footer>
      </form>
    </Modal>
  );
}

function TaskRow({ task, event, owners, onUpdate, onEdit, onDelete }: { task: TaskItem; event: EventItem; owners: { value: string; label: string }[]; onUpdate: (next: TaskItem) => void; onEdit: () => void; onDelete?: () => void }) {
  const { members, departments } = useTeam();
  const current = ownerValue(task.memberId, task.departmentId);
  const ownerOptions = [...owners, ...(current && !owners.some((o) => o.value === current) ? [{ value: current, label: assigneeLabel(task, members, departments) }] : [])];
  const overdue = Boolean(task.due && task.due < new Date().toISOString().slice(0, 10) && !task.done);
  function changeOwner(value: string) {
    const { memberId, departmentId } = parseOwnerValue(value);
    onUpdate({ ...task, memberId, departmentId, assignee: ownerCache(memberId, departmentId, members, departments) });
  }
  function changeProgress(progress: TaskStatus) { onUpdate({ ...task, progress, done: progress === "done" }); }
  return (
    <div className={`task-row ${task.done ? "task-row--done" : ""} ${overdue ? "task-row--overdue" : ""}`}>
      <button className={`checkbox ${task.done ? "checkbox--on" : ""}`} role="checkbox" aria-checked={task.done} aria-label={`Complete ${task.title}`} onClick={() => changeProgress(task.done ? "todo" : "done")}>{task.done && <IconCheck size={12} />}</button>
      <button type="button" className="task-row__main task-row__edit" onClick={onEdit}>
        <span className="task-row__title">{task.title}</span>
        <span className="task-row__meta">{task.description || event.name}</span>
      </button>
      <Tag tone={task.priority}>{task.priority === "high" ? "High" : task.priority === "medium" ? "Medium" : "Low"}</Tag>
      <span className={`task-row__due ${overdue ? "task-row__due--hot" : ""}`}>{task.due ? `${overdue ? "Overdue · " : ""}${formatDate(task.due)}` : "No deadline"}</span>
      <div className="task-row__owner"><Select value={current} onChange={changeOwner} options={ownerOptions} /></div>
      <div className="task-row__progress"><Select value={task.progress} onChange={(v) => changeProgress(v as TaskStatus)} options={progressOptions} /></div>
      {onDelete && <button className="icon-btn task-row__delete" onClick={onDelete} aria-label={`Delete ${task.title}`} title="Delete task"><IconX size={14} /></button>}
    </div>
  );
}

export function Tasks({ data, events, onUpdate, embedded = false, eventScope, onCreate, onDelete }: {
  data: TaskItem[]; events: EventItem[]; onUpdate: (next: TaskItem) => void; embedded?: boolean; eventScope?: EventItem;
  onCreate?: (task: TaskItem, action: "created" | "updated") => Promise<boolean>; onDelete?: (task: TaskItem) => void;
}) {
  const { crew, members, departments, roles } = useTeam();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<TaskItem | null | false>(false);
  const [view, setView] = useState<"list" | "board">("list");
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dropStatus, setDropStatus] = useState<TaskStatus | null>(null);
  const isUnassigned = (t: TaskItem) => !t.memberId && !t.departmentId;
  const counts = useMemo(() => ({ all: data.length, open: data.filter((t) => !t.done).length, done: data.filter((t) => t.done).length, unassigned: data.filter((t) => !t.done && isUnassigned(t)).length }), [data]);
  const ownersFor = (eventId: string) => {
    const people = crewRows(eventId, crew, members, departments, roles).map((r) => ({ value: `m:${r.member.id}`, label: r.member.name }));
    const teams = departments.filter((d) => d.eventId === eventId).map((d) => ({ value: `d:${d.id}`, label: `${d.name} team` }));
    return [{ value: "", label: "Unassigned" }, ...people, ...teams];
  };
  const filtered = data.filter((t) => {
    if (filter === "open" && t.done) return false;
    if (filter === "done" && !t.done) return false;
    if (filter === "unassigned" && (t.done || !isUnassigned(t))) return false;
    const q = query.trim().toLowerCase();
    return !q || t.title.toLowerCase().includes(q) || (t.description ?? "").toLowerCase().includes(q);
  }).sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
  const statusFor = (t: TaskItem): TaskStatus => t.progress ?? (t.done ? "done" : "todo");

  function renderTask(task: TaskItem, event: EventItem) {
    return <TaskRow key={task.id} task={task} event={event} owners={ownersFor(event.id)} onUpdate={onUpdate} onEdit={() => setEditor(task)} onDelete={onDelete ? () => onDelete(task) : undefined} />;
  }

  const body = (
    <Card className="table-card task-manager">
      <div className="table-toolbar task-manager__toolbar">
        <ChipGroup<Filter> value={filter} onChange={setFilter} options={[{ value: "all", label: "All", count: counts.all }, { value: "open", label: "Open", count: counts.open }, { value: "unassigned", label: "Unassigned", count: counts.unassigned }, { value: "done", label: "Completed", count: counts.done }]} />
        <div className="task-manager__actions">
          {eventScope && <div className="chip-group task-manager__view" aria-label="Task view"><button className={`chip ${view === "list" ? "chip--active" : ""}`} onClick={() => setView("list")}>List</button><button className={`chip ${view === "board" ? "chip--active" : ""}`} onClick={() => setView("board")}>Board</button></div>}
          <SearchInput value={query} onChange={setQuery} placeholder="Search tasks…" className="table-toolbar__search" />
          {eventScope && onCreate && <Button variant="primary" onClick={() => setEditor(null)}><IconPlus size={14} /> Add task</Button>}
        </div>
      </div>
      {filtered.length === 0 ? (
        <EmptyState icon={<IconTasks size={22} />} title={data.length === 0 ? "No tasks for this event yet" : "No tasks match these filters"} hint={data.length === 0 ? "Create the first task to start preparing this event." : "Try a different search or filter."} action={eventScope && onCreate && data.length === 0 ? <Button variant="primary" onClick={() => setEditor(null)}><IconPlus size={14} /> Create task</Button> : undefined} />
      ) : view === "board" && eventScope ? (
        <div className="task-board">{progressOptions.map((status) => <section className={`task-board__column ${dropStatus === status.value ? "task-board__column--drop" : ""}`} key={status.value} onDragOver={(e) => { if (!dragTaskId) return; e.preventDefault(); setDropStatus(status.value); }} onDragLeave={() => setDropStatus(null)} onDrop={(e) => { e.preventDefault(); const task = data.find((t) => t.id === dragTaskId); if (task && statusFor(task) !== status.value) onUpdate({ ...task, progress: status.value, done: status.value === "done" }); setDragTaskId(null); setDropStatus(null); }}><header><strong>{status.label}</strong><span>{filtered.filter((task) => statusFor(task) === status.value).length}</span></header>{filtered.filter((task) => statusFor(task) === status.value).map((task) => <article className="task-board__card" key={task.id} draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", task.id); setDragTaskId(task.id); }} onDragEnd={() => { setDragTaskId(null); setDropStatus(null); }}><button className="task-row__edit" onClick={() => setEditor(task)}><strong>{task.title}</strong><small>{task.due ? formatDate(task.due) : "No deadline"}</small></button><div><Tag tone={task.priority}>{task.priority}</Tag><Select value={task.progress} onChange={(v) => onUpdate({ ...task, progress: v as TaskStatus, done: v === "done" })} options={progressOptions} /></div></article>)}</section>)}</div>
      ) : (
        <div className="task-groups"><section className="task-group"><div className="task-group__rows">{filtered.map((task) => { const event = eventScope ?? events.find((item) => item.id === task.eventId); return event ? renderTask(task, event) : null; })}</div></section></div>
      )}
      {eventScope && onCreate && editor !== false && <TaskEditor key={editor?.id ?? "new-task"} event={eventScope} task={editor || undefined} onSave={onCreate} onClose={() => setEditor(false)} />}
    </Card>
  );
  if (embedded) return body;
  return <div className="page"><PageHeader eyebrow="Planning" title="Tasks" subtitle={`${counts.open} open · ${counts.done} completed`} />{body}</div>;
}
