import { useState, type FormEvent } from "react";
import type { Department, EventItem, TaskItem } from "../../data";
import { Avatar, Button, ConfirmDialog, EmptyState, Field, Modal, Select, TextInput } from "../../components/ui";
import { IconEdit, IconPlus, IconTasks, IconUsers, IconX } from "../../components/icons";
import { SUGGESTED_DEPARTMENTS, crewRows, departmentOpenTasks, newId, type CrewRow } from "./model";
import { useTeam } from "./store";

export function DepartmentsTab({ event, tasks }: { event: EventItem; tasks: TaskItem[] }) {
  const team = useTeam();
  const [dialog, setDialog] = useState<{ kind: "new" } | { kind: "edit"; dept: Department } | { kind: "delete"; dept: Department } | null>(null);
  const [adding, setAdding] = useState(false);
  const [dragMemberId, setDragMemberId] = useState<string | null>(null);
  const [dropDeptId, setDropDeptId] = useState<string | null>(null);

  const depts = team.departments.filter((d) => d.eventId === event.id).sort((a, b) => a.position - b.position);
  const rows = crewRows(event.id, team.crew, team.members, team.departments, team.roles);

  async function addSuggested() {
    setAdding(true);
    const existing = new Set(depts.map((d) => d.name.toLowerCase()));
    let position = depts.length;
    for (const s of SUGGESTED_DEPARTMENTS) {
      if (existing.has(s.name.toLowerCase())) continue;
      const ok = await team.saveDepartment({ id: newId("dept"), eventId: event.id, name: s.name, description: s.description, coordinatorId: null, position: position++ });
      if (!ok) break;
    }
    setAdding(false);
  }

  /** Moves a person into a department. Clears the old department's coordinator if it was this person. */
  async function moveMember(row: CrewRow, toDeptId: string | null) {
    const from = row.department;
    const ok = await team.saveCrew({ ...row.crew, departmentId: toDeptId });
    if (ok && from && from.coordinatorId === row.member.id && from.id !== toDeptId) {
      await team.saveDepartment({ ...from, coordinatorId: null });
    }
  }

  /** Drop handler: moves the dragged person into the department card they were dropped on. */
  async function dropMember(deptId: string) {
    const row = rows.find((r) => r.member.id === dragMemberId);
    setDragMemberId(null);
    setDropDeptId(null);
    if (row && row.department?.id !== deptId) await moveMember(row, deptId);
  }

  async function setCoordinator(dept: Department, memberId: string | null) {
    await team.saveDepartment({ ...dept, coordinatorId: memberId });
  }

  if (depts.length === 0) {
    return (
      <section className="team-section">
        <EmptyState
          icon={<IconUsers size={22} />}
          title="No departments for this event yet"
          hint="Departments group your crew by area, such as Production or Logistics. Start from a suggested set, or create your own."
        />
        <div className="team-empty-actions">
          <Button variant="primary" onClick={addSuggested} disabled={adding}>
            {adding ? "Adding…" : "Add suggested departments"}
          </Button>
          <Button variant="secondary" onClick={() => setDialog({ kind: "new" })}>
            <IconPlus size={15} />
            Create a department
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="team-section" aria-label="Departments">
      <div className="team-toolbar team-toolbar--end">
        <span className="muted-text">
          {depts.length} {depts.length === 1 ? "department" : "departments"}
        </span>
        <Button variant="primary" onClick={() => setDialog({ kind: "new" })}>
          <IconPlus size={15} />
          New department
        </Button>
      </div>

      <div className="dept-grid">
        {depts.map((dept) => {
          const members = rows.filter((r) => r.department?.id === dept.id);
          const coordinator = members.find((r) => r.member.id === dept.coordinatorId);
          const others = rows.filter((r) => r.department?.id !== dept.id);
          const open = departmentOpenTasks(dept, tasks, team.crew);
          return (
            <article
              className={`card dept-card ${dropDeptId === dept.id ? "dept-card--drop" : ""}`}
              key={dept.id}
              onDragOver={(e) => {
                if (!dragMemberId) return;
                e.preventDefault();
                setDropDeptId(dept.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropDeptId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                void dropMember(dept.id);
              }}
            >
              <header className="dept-card__header">
                <div className="dept-card__title">
                  <h3>{dept.name}</h3>
                  {dept.description && <p className="muted-text">{dept.description}</p>}
                </div>
                <div className="dept-card__actions">
                  <Button variant="ghost" onClick={() => setDialog({ kind: "edit", dept })} aria-label={`Edit ${dept.name}`}>
                    <IconEdit size={14} />
                    Edit
                  </Button>
                  <Button variant="ghost" onClick={() => setDialog({ kind: "delete", dept })} aria-label={`Delete ${dept.name}`}>
                    Delete
                  </Button>
                </div>
              </header>

              <div className="dept-card__stats">
                <span>
                  <IconUsers size={14} /> {members.length} {members.length === 1 ? "person" : "people"}
                </span>
                <span>
                  <IconTasks size={14} /> {open} open {open === 1 ? "task" : "tasks"}
                </span>
              </div>

              <div className="dept-card__coordinator">
                <span className="field__label">Coordinator</span>
                {members.length === 0 ? (
                  <span className="muted-text">Add people to pick a coordinator.</span>
                ) : (
                  <Select
                    value={coordinator?.member.id ?? ""}
                    onChange={(v) => setCoordinator(dept, v || null)}
                    options={[{ value: "", label: "Not set" }, ...members.map((r) => ({ value: r.member.id, label: r.member.name }))]}
                  />
                )}
              </div>

              <ul className="dept-card__members">
                {members.length === 0 && <li className="muted-text">No one in this department yet.</li>}
                {members.map((r) => (
                  <li
                    key={r.member.id}
                    className="dept-member"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", r.member.id);
                      setDragMemberId(r.member.id);
                    }}
                    onDragEnd={() => {
                      setDragMemberId(null);
                      setDropDeptId(null);
                    }}
                  >
                    <Avatar name={r.member.name} size="sm" />
                    <span className="dept-member__name">
                      {r.member.name}
                      {r.member.id === dept.coordinatorId && <span className="badge badge--success">Coordinator</span>}
                    </span>
                    <button
                      className="icon-btn"
                      aria-label={`Remove ${r.member.name} from ${dept.name}`}
                      title="Remove from department"
                      onClick={() => moveMember(r, null)}
                    >
                      <IconX size={13} />
                    </button>
                  </li>
                ))}
              </ul>

              {others.length > 0 && (
                <Select
                  value=""
                  onChange={(v) => {
                    const row = others.find((r) => r.member.id === v);
                    if (row) void moveMember(row, dept.id);
                  }}
                  options={[
                    { value: "", label: "+ Add someone from this event" },
                    ...others.map((r) => ({
                      value: r.member.id,
                      label: r.department ? `${r.member.name} (in ${r.department.name})` : r.member.name,
                    })),
                  ]}
                />
              )}
            </article>
          );
        })}
      </div>

      {dialog?.kind === "new" && <DepartmentDialog eventId={event.id} position={depts.length} onClose={() => setDialog(null)} />}
      {dialog?.kind === "edit" && (
        <DepartmentDialog eventId={event.id} dept={dialog.dept} position={dialog.dept.position} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "delete" && (
        <DeleteDepartment dept={dialog.dept} rows={rows} onClose={() => setDialog(null)} />
      )}
    </section>
  );
}

function DepartmentDialog({
  eventId,
  dept,
  position,
  onClose,
}: {
  eventId: string;
  dept?: Department;
  position: number;
  onClose: () => void;
}) {
  const team = useTeam();
  const [name, setName] = useState(dept?.name ?? "");
  const [description, setDescription] = useState(dept?.description ?? "");
  const [busy, setBusy] = useState(false);
  const clash = team.departments.some(
    (d) => d.eventId === eventId && d.id !== dept?.id && d.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  const valid = name.trim().length > 0 && !clash && !busy;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    const ok = await team.saveDepartment({
      id: dept?.id ?? newId("dept"),
      eventId,
      name: name.trim(),
      description: description.trim(),
      coordinatorId: dept?.coordinatorId ?? null,
      position,
    });
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Modal title={dept ? "Edit department" : "New department"} subtitle="Departments are specific to this event." onClose={onClose}>
      <form className="modal__form" onSubmit={submit}>
        <Field label="Name">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Stage Management" autoFocus />
        </Field>
        {clash && <p className="form-error">This event already has a department with that name.</p>}
        <Field label="What does this team do? (optional)">
          <textarea
            className="text-area"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short note for the crew"
          />
        </Field>
        <footer className="modal__footer">
          <span />
          <div className="modal__footer-actions">
            <Button variant="ghost" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={!valid}>
              {dept ? "Save" : "Create department"}
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}

function DeleteDepartment({ dept, rows, onClose }: { dept: Department; rows: CrewRow[]; onClose: () => void }) {
  const team = useTeam();
  const people = rows.filter((r) => r.department?.id === dept.id).length;
  return (
    <ConfirmDialog
      title={`Delete ${dept.name}?`}
      message={`${people} ${people === 1 ? "person" : "people"} will stay on the event without a department, and tasks assigned only to this team will become unassigned. Nothing else is removed.`}
      confirmLabel="Delete department"
      onCancel={onClose}
      onConfirm={async () => {
        const ok = await team.deleteDepartment(dept.id);
        if (ok) onClose();
      }}
    />
  );
}
