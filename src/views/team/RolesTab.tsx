import { useState, type FormEvent } from "react";
import type { EventItem, TeamRole } from "../../data";
import { Avatar, Button, ConfirmDialog, EmptyState, Field, Modal, TextInput } from "../../components/ui";
import { IconEdit, IconPlus, IconUsers } from "../../components/icons";
import { SUGGESTED_ROLES, crewRows, newId } from "./model";
import { useTeam } from "./store";

export function RolesTab({ event }: { event: EventItem }) {
  const team = useTeam();
  const [dialog, setDialog] = useState<{ kind: "new" } | { kind: "edit"; role: TeamRole } | { kind: "delete"; role: TeamRole } | null>(null);
  const [adding, setAdding] = useState(false);

  const roles = team.roles.filter((r) => r.eventId === event.id);
  const rows = crewRows(event.id, team.crew, team.members, team.departments, team.roles);

  async function addSuggested() {
    setAdding(true);
    const existing = new Set(roles.map((r) => r.name.toLowerCase()));
    for (const s of SUGGESTED_ROLES) {
      if (existing.has(s.name.toLowerCase())) continue;
      const ok = await team.saveRole({ id: newId("role"), eventId: event.id, name: s.name, responsibilities: s.responsibilities });
      if (!ok) break;
    }
    setAdding(false);
  }

  if (roles.length === 0) {
    return (
      <section className="team-section">
        <EmptyState
          icon={<IconUsers size={22} />}
          title="No roles for this event yet"
          hint="Roles describe what a person does on the day, such as Check-in Staff. One person can hold several roles."
        />
        <div className="team-empty-actions">
          <Button variant="primary" onClick={addSuggested} disabled={adding}>
            {adding ? "Adding…" : "Add suggested roles"}
          </Button>
          <Button variant="secondary" onClick={() => setDialog({ kind: "new" })}>
            <IconPlus size={15} />
            Create a role
          </Button>
        </div>
        {dialog?.kind === "new" && <RoleDialog eventId={event.id} onClose={() => setDialog(null)} />}
      </section>
    );
  }

  return (
    <section className="team-section" aria-label="Roles and responsibilities">
      <div className="team-toolbar team-toolbar--end">
        <span className="muted-text">
          {roles.length} {roles.length === 1 ? "role" : "roles"}
        </span>
        <Button variant="primary" onClick={() => setDialog({ kind: "new" })}>
          <IconPlus size={15} />
          New role
        </Button>
      </div>

      <div className="role-list">
        {roles.map((role) => {
          const holders = rows.filter((r) => r.crew.roleIds.includes(role.id));
          return (
            <article className="card role-card" key={role.id}>
              <div className="role-card__main">
                <h3>{role.name}</h3>
                {role.responsibilities && <p className="muted-text">{role.responsibilities}</p>}
                <div className="role-card__holders">
                  {holders.length === 0 ? (
                    <span className="muted-text">No one holds this role yet.</span>
                  ) : (
                    holders.map((h) => (
                      <span className="holder-chip" key={h.member.id}>
                        <Avatar name={h.member.name} size="sm" />
                        {h.member.name}
                      </span>
                    ))
                  )}
                </div>
              </div>
              <div className="role-card__actions">
                <Button variant="ghost" onClick={() => setDialog({ kind: "edit", role })} aria-label={`Edit ${role.name}`}>
                  <IconEdit size={14} />
                  Edit
                </Button>
                <Button variant="ghost" onClick={() => setDialog({ kind: "delete", role })} aria-label={`Delete ${role.name}`}>
                  Delete
                </Button>
              </div>
            </article>
          );
        })}
      </div>

      {dialog?.kind === "new" && <RoleDialog eventId={event.id} onClose={() => setDialog(null)} />}
      {dialog?.kind === "edit" && <RoleDialog eventId={event.id} role={dialog.role} onClose={() => setDialog(null)} />}
      {dialog?.kind === "delete" && (
        <ConfirmDialog
          title={`Delete ${dialog.role.name}?`}
          message={`It will be removed from everyone who holds it${
            rows.some((r) => r.crew.roleIds.includes(dialog.role.id)) ? "" : " (no one does yet)"
          }. People stay on the event.`}
          confirmLabel="Delete role"
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            if (await team.deleteRole(dialog.role.id)) setDialog(null);
          }}
        />
      )}
    </section>
  );
}

function RoleDialog({ eventId, role, onClose }: { eventId: string; role?: TeamRole; onClose: () => void }) {
  const team = useTeam();
  const [name, setName] = useState(role?.name ?? "");
  const [responsibilities, setResponsibilities] = useState(role?.responsibilities ?? "");
  const [busy, setBusy] = useState(false);
  const clash = team.roles.some(
    (r) => r.eventId === eventId && r.id !== role?.id && r.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  const valid = name.trim().length > 0 && !clash && !busy;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    const ok = await team.saveRole({
      id: role?.id ?? newId("role"),
      eventId,
      name: name.trim(),
      responsibilities: responsibilities.trim(),
    });
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Modal title={role ? "Edit role" : "New role"} subtitle="Describe what this role covers so the crew knows what to do." onClose={onClose}>
      <form className="modal__form" onSubmit={submit}>
        <Field label="Role name">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Check-in Staff" autoFocus />
        </Field>
        {clash && <p className="form-error">This event already has a role with that name.</p>}
        <Field label="Responsibilities">
          <textarea
            className="text-area"
            rows={4}
            value={responsibilities}
            onChange={(e) => setResponsibilities(e.target.value)}
            placeholder="What does this person do, and when?"
          />
        </Field>
        <footer className="modal__footer">
          <span />
          <div className="modal__footer-actions">
            <Button variant="ghost" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={!valid}>
              {role ? "Save" : "Create role"}
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}
