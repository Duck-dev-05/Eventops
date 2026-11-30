import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { CrewAssignment, CrewStatus, EventItem } from "../../data";
import { Avatar, Button, ChipGroup, ConfirmDialog, EmptyState, Field, Modal, SearchInput, Select, Tag, TextInput } from "../../components/ui";
import { IconEdit, IconPlus, IconUsers } from "../../components/icons";
import { cloudConfigured } from "../../services/supabase";
import { sendTeamInvitation } from "../../services/team-invitations";
import { crewRows, crewStatusLabel, type CrewRow } from "./model";
import { useTeam } from "./store";

type StatusFilter = "all" | CrewStatus;

export function MembersTab({ event }: { event: EventItem }) {
  const team = useTeam();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [deptFilter, setDeptFilter] = useState("all");
  const [dialog, setDialog] = useState<{ memberId: string | null } | null>(null);
  const [editMemberId, setEditMemberId] = useState<string | null>(null);

  const rows = useMemo(
    () => crewRows(event.id, team.crew, team.members, team.departments, team.roles),
    [event.id, team.crew, team.members, team.departments, team.roles],
  );
  const eventDepts = team.departments.filter((d) => d.eventId === event.id);

  const counts = {
    all: rows.length,
    confirmed: rows.filter((r) => r.crew.status === "confirmed").length,
    invited: rows.filter((r) => r.crew.status === "invited").length,
    unavailable: rows.filter((r) => r.crew.status === "unavailable").length,
  };

  const q = query.trim().toLowerCase();
  const visible = rows.filter((r) => {
    if (status !== "all" && r.crew.status !== status) return false;
    if (deptFilter === "none" && r.department) return false;
    if (deptFilter !== "all" && deptFilter !== "none" && r.department?.id !== deptFilter) return false;
    if (!q) return true;
    const m = r.member;
    return [m.name, m.email, m.phone, m.title, ...r.roles.map((x) => x.name)].some((v) => v.toLowerCase().includes(q));
  });

  const editing = dialog ? rows.find((r) => r.member.id === dialog.memberId) ?? null : null;

  function changeCrew(row: CrewRow, patch: Partial<CrewAssignment>) {
    void team.saveCrew({ ...row.crew, ...patch });
  }

  return (
    <section className="team-section" aria-label="Team members">
      <div className="team-toolbar">
        <SearchInput value={query} onChange={setQuery} placeholder="Search name, email, role…" className="team-toolbar__search" />
        <Select
          value={deptFilter}
          onChange={setDeptFilter}
          options={[
            { value: "all", label: "All departments" },
            { value: "none", label: "No department" },
            ...eventDepts.map((d) => ({ value: d.id, label: d.name })),
          ]}
        />
        <Button variant="primary" onClick={() => setDialog({ memberId: null })}>
          <IconPlus size={15} />
          Add person
        </Button>
      </div>

      {rows.length > 0 && (
        <ChipGroup<StatusFilter>
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All", count: counts.all },
            { value: "confirmed", label: "Confirmed", count: counts.confirmed },
            { value: "invited", label: "Not confirmed", count: counts.invited },
            { value: "unavailable", label: "Unavailable", count: counts.unavailable },
          ]}
        />
      )}

      {rows.length === 0 ? (
        <EmptyState
          icon={<IconUsers size={22} />}
          title="No one is on this event yet"
          hint="Add people from your team directory, or create a new person. Their department, roles and shift are set per event."
        />
      ) : visible.length === 0 ? (
        <EmptyState icon={<IconUsers size={22} />} title="No one matches these filters" hint="Try a different search or clear the filters." />
      ) : (
        <div className="team-table" role="table" aria-label="Crew on this event">
          <div className="team-table__head team-table__row--members" role="row">
            <span role="columnheader">Person</span>
            <span role="columnheader">Department</span>
            <span role="columnheader">Roles</span>
            <span role="columnheader">Status</span>
            <span role="columnheader" className="team-table__end">
              Actions
            </span>
          </div>
          {visible.map((row) => (
            <div className="team-table__row team-table__row--members" role="row" key={row.member.id}>
              <div className="person" role="cell">
                <Avatar name={row.member.name} size="sm" />
                <div className="person__text">
                  <span className="person__name">{row.member.name}</span>
                  <span className="person__meta">
                    {row.member.title || row.member.email || "No job title"}
                  </span>
                </div>
              </div>
              <div role="cell">
                <Select
                  value={row.department?.id ?? ""}
                  onChange={(v) => changeCrew(row, { departmentId: v || null })}
                  options={[{ value: "", label: "No department" }, ...eventDepts.map((d) => ({ value: d.id, label: d.name }))]}
                />
              </div>
              <div className="tag-list" role="cell">
                {row.roles.length === 0 ? (
                  <span className="muted-text">No role</span>
                ) : (
                  row.roles.map((r) => <Tag key={r.id}>{r.name}</Tag>)
                )}
              </div>
              <div role="cell">
                <Select
                  value={row.crew.status}
                  onChange={(v) => changeCrew(row, { status: v as CrewStatus })}
                  options={(Object.keys(crewStatusLabel) as CrewStatus[]).map((s) => ({ value: s, label: crewStatusLabel[s] }))}
                />
              </div>
              <div className="team-table__end" role="cell">
                <Button variant="ghost" onClick={() => setDialog({ memberId: row.member.id })} aria-label={`Edit ${row.member.name}`}>
                  <IconEdit size={14} />
                  Edit
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {dialog && (
        <CrewDialog
          event={event}
          existing={editing}
          onEditExisting={(memberId) => { setDialog(null); setEditMemberId(memberId); }}
          onClose={() => setDialog(null)}
        />
      )}
      {editMemberId && (() => {
        const row = rows.find((item) => item.member.id === editMemberId);
        return row ? <CrewDialog key={row.member.id} event={event} existing={row} onEditExisting={() => undefined} onClose={() => setEditMemberId(null)} /> : null;
      })()}
    </section>
  );
}

/**
 * Adds a person to the event or edits their details for it.
 * Existing people are picked from the directory, so the same person never gets a second record.
 */
function CrewDialog({ event, existing, onEditExisting, onClose }: { event: EventItem; existing: CrewRow | null; onEditExisting: (memberId: string) => void; onClose: () => void }) {
  const team = useTeam();
  const onEvent = new Set(team.crew.filter((c) => c.eventId === event.id).map((c) => c.memberId));
  const available = team.members.filter((m) => !onEvent.has(m.id));
  const eventDepts = team.departments.filter((d) => d.eventId === event.id);
  const eventRoles = team.roles.filter((r) => r.eventId === event.id);

  const [pick, setPick] = useState<string>(existing ? existing.member.id : available.length ? "" : "new");
  const isNew = !existing && pick === "new";
  const isExisting = !existing && pick !== "new" && pick !== "";
  const selectedDirectoryPerson = isExisting ? team.members.find((member) => member.id === pick) : undefined;
  const showPersonFields = Boolean(existing) || isNew;

  const [name, setName] = useState(existing?.member.name ?? "");
  const [email, setEmail] = useState(existing?.member.email ?? "");
  const [directoryInviteEmail, setDirectoryInviteEmail] = useState(selectedDirectoryPerson?.email ?? "");
  useEffect(() => {
    setDirectoryInviteEmail(selectedDirectoryPerson?.email ?? "");
  }, [pick, selectedDirectoryPerson?.email]);
  const inviteEmail = isNew || existing ? email.trim() : directoryInviteEmail.trim();
  const inviteName = isNew || existing ? name.trim() : selectedDirectoryPerson?.name ?? "";
  const [savedMemberId, setSavedMemberId] = useState<string | null>(existing?.member.id ?? null);
  const [phone, setPhone] = useState(existing?.member.phone ?? "");
  const [title, setTitle] = useState(existing?.member.title ?? "");
  const [departmentId, setDepartmentId] = useState(existing?.crew.departmentId ?? "");
  const [crewStatus, setCrewStatus] = useState<CrewStatus>(existing?.crew.status ?? "invited");
  const [shiftStart, setShiftStart] = useState(existing?.crew.shiftStart ?? "");
  const [shiftEnd, setShiftEnd] = useState(existing?.crew.shiftEnd ?? "");
  const [roleIds, setRoleIds] = useState<string[]>(existing?.crew.roleIds ?? []);
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invitationSent, setInvitationSent] = useState(false);

  useEffect(() => {
    setError(null);
    setInvitationSent(false);
  }, [pick, name, email, directoryInviteEmail, departmentId]);

  const emailClash =
    showPersonFields && email.trim()
      ? team.members.find((m) => m.id !== existing?.member.id && m.email && m.email.toLowerCase() === email.trim().toLowerCase())
      : undefined;

  const shiftError = shiftStart && shiftEnd && shiftEnd <= shiftStart ? "The shift must end after it starts." : null;
  const nameOk = showPersonFields ? name.trim().length > 0 : Boolean(isExisting);
  const inviteEmailOk = !cloudConfigured || !inviteEmail || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail);
  const valid = nameOk && inviteEmailOk && !emailClash && (!showMoreDetails || !shiftError) && !busy;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError(null);
    let memberId = savedMemberId ?? (isExisting ? pick : null);
    if (showPersonFields) {
      memberId = await team.saveMember({ id: savedMemberId ?? undefined, name: name.trim(), email: email.trim(), phone: phone.trim(), title: title.trim() });
      if (!memberId) {
        setBusy(false);
        return;
      }
      setSavedMemberId(memberId);
    }
    if (!memberId) {
      setBusy(false);
      return;
    }
    const ok = await team.saveCrew({
      eventId: event.id,
      memberId,
      departmentId: departmentId || null,
      status: crewStatus,
      shiftStart,
      shiftEnd,
      roleIds,
    });
    if (!ok) {
      setBusy(false);
      setError("Changes were not saved. Check the message above and try again.");
      return;
    }
    let successMessage = `${inviteName || team.members.find((member) => member.id === memberId)?.name || "Team member"} added to ${event.name}.`;
    if (!existing && cloudConfigured && inviteEmail) {
      try {
        const invitation = await sendTeamInvitation({ eventId: event.id, email: inviteEmail, name: inviteName });
        if (invitation.status === "existing-account-added") {
          await team.saveCrew({
            eventId: event.id,
            memberId,
            departmentId: departmentId || null,
            status: "confirmed",
            shiftStart,
            shiftEnd,
            roleIds,
          });
        }
        successMessage += invitation.status === "invitation-sent"
          ? ` Supabase accepted the invitation email for delivery to ${inviteEmail}.`
          : invitation.status === "existing-account-added"
            ? ` The confirmed EventOps account for ${inviteEmail} was added to the event; no email was sent.`
            : ` An invitation is already pending for ${inviteEmail}; no email was sent by this retry.`;
      } catch (inviteError) {
        const reason = inviteError instanceof Error ? inviteError.message : String(inviteError);
        successMessage += ` Invitation email was not sent: ${reason}`;
      }
    }
    setBusy(false);
    team.notify(successMessage);
    onClose();
  }

  async function sendInvitationAgain() {
    if (!existing || !cloudConfigured || !inviteEmail || !name.trim() || emailClash) return;
    setBusy(true);
    setError(null);
    const memberId = await team.saveMember({
      id: existing.member.id,
      name: name.trim(),
      email: inviteEmail,
      phone: phone.trim(),
      title: title.trim(),
    });
    if (!memberId) {
      setBusy(false);
      return;
    }
    try {
      const invitation = await sendTeamInvitation({ eventId: event.id, email: inviteEmail, name: inviteName });
      if (invitation.status === "invitation-sent") {
        setInvitationSent(true);
        team.notify(`Supabase accepted the invitation email for delivery to ${inviteEmail}.`);
      } else if (invitation.status === "existing-account-added") {
        await team.saveCrew({ ...existing.crew, status: "confirmed" });
        team.notify(`The confirmed EventOps account for ${inviteEmail} was added to ${event.name}; no email was sent.`);
        onClose();
      } else {
        setError(`An invitation is already pending for ${inviteEmail}. No email was sent by this retry; the recipient should check their inbox or contact the project administrator about Auth email delivery.`);
      }
    } catch (inviteError) {
      setError(`The person is already on this event, but the invitation email was not sent. ${inviteError instanceof Error ? inviteError.message : String(inviteError)}`);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!existing) return;
    const ok = await team.removeCrew(event.id, existing.member.id);
    if (ok) onClose();
    else setRemoving(false);
  }

  if (removing && existing) {
    return (
      <ConfirmDialog
        title={`Remove ${existing.member.name}?`}
        message="They will leave this event. Their department, roles and shift for it are removed, and their tasks here become unassigned. Their directory record stays."
        confirmLabel="Remove from event"
        onConfirm={remove}
        onCancel={() => setRemoving(false)}
      />
    );
  }

  return (
    <Modal
      title={existing ? `Edit ${existing.member.name}` : "Add person to event"}
      subtitle={existing ? event.name : "Choose someone from your directory or add a new person."}
      onClose={onClose}
    >
      <form className="modal__form" onSubmit={submit}>
        {!existing && (
          <Field label="Person">
            <Select
              value={pick}
              onChange={setPick}
              options={[
                { value: "", label: available.length ? "Choose a person…" : "Everyone in the directory is already on this event" },
                ...available.map((m) => ({ value: m.id, label: m.title ? `${m.name} · ${m.title}` : m.name })),
                { value: "new", label: "+ New person" },
              ]}
            />
          </Field>
        )}

        {isExisting && cloudConfigured && (
          <Field label="Email for invitation">
            <TextInput type="email" value={directoryInviteEmail} onChange={(e) => setDirectoryInviteEmail(e.target.value)} placeholder="name@example.com" />
          </Field>
        )}

        {showPersonFields && (
          <>
            <div className="modal__form-grid">
              <Field label="Full name">
                <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ana Morales" autoFocus={isNew} />
              </Field>
              <Field label={cloudConfigured ? "Email for invitation" : "Email (optional)"}>
                <TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
              </Field>
            </div>
            {emailClash ? (
              <div className="form-hint" role="status">
                {onEvent.has(emailClash.id) ? (
                  <>
                    <span>{emailClash.name} is already on this event. No duplicate will be created.</span>{" "}
                    <button type="button" className="link-btn" onClick={() => onEditExisting(emailClash.id)}>Edit existing assignment</button>
                  </>
                ) : (
                  <span>{emailClash.name} already uses this email. Choose them from the Person list instead of creating a second record.</span>
                )}
              </div>
            ) : (
              existing && <p className="form-hint">Contact changes apply everywhere this person works.</p>
            )}
          </>
        )}

        <Field label="Department">
          <Select
            value={departmentId}
            onChange={setDepartmentId}
            options={[{ value: "", label: "No department" }, ...eventDepts.map((d) => ({ value: d.id, label: d.name }))]}
          />
        </Field>

        {!existing && (
          <p className="team-invite-note" role="note">
            {cloudConfigured
              ? isExisting
                ? inviteEmail
                  ? `The invite will be sent to ${inviteEmail}. If they already have a confirmed EventOps account for this email, they will be added directly without another email.`
                  : "Enter their email address to send an invitation with the event join link and desktop app download."
                : email.trim()
                  ? "Adding them will send an invitation email. If they already have a confirmed EventOps account for this email, they will be added directly without another email."
                  : "Add an email address to send an invitation. Without one, this only adds them to the event."
              : "This adds them to the local team list only; no invitation email is sent."}
          </p>
        )}

        {existing && (
          <div className="team-member-more">
            <button
              className="team-member-more__toggle"
              type="button"
              aria-expanded={showMoreDetails}
              onClick={() => setShowMoreDetails((open) => !open)}
            >
              <span>{showMoreDetails ? "Hide extra details" : "More details"}</span>
              <span className="team-member-more__summary">Phone, title, status, shift and roles</span>
              <span aria-hidden="true">{showMoreDetails ? "−" : "+"}</span>
            </button>
            {showMoreDetails && (
            <div className="team-member-more__content">
              {showPersonFields && (
                <div className="modal__form-grid">
                  <Field label="Job title (optional)">
                    <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Stage manager" />
                  </Field>
                  <Field label="Phone (optional)">
                    <TextInput type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 0100" />
                  </Field>
                </div>
              )}
              <div className="modal__form-grid">
                <Field label="Status">
                  <Select
                    value={crewStatus}
                    onChange={(v) => setCrewStatus(v as CrewStatus)}
                    options={(Object.keys(crewStatusLabel) as CrewStatus[]).map((s) => ({ value: s, label: crewStatusLabel[s] }))}
                  />
                </Field>
                <span />
              </div>
              <div className="modal__form-grid">
                <Field label="Shift starts">
                  <TextInput type="datetime-local" value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} />
                </Field>
                <Field label="Shift ends">
                  <TextInput type="datetime-local" value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} />
                </Field>
              </div>
              {shiftError && <p className="form-error">{shiftError}</p>}
              <div className="field">
                <span className="field__label">Roles</span>
                {eventRoles.length === 0 ? (
                  <p className="form-hint">No roles yet. Add them in the Roles tab to assign them here.</p>
                ) : (
                  <div className="check-list">
                    {eventRoles.map((r) => (
                      <label className="check-row" key={r.id}>
                        <input
                          type="checkbox"
                          checked={roleIds.includes(r.id)}
                          onChange={(e) =>
                            setRoleIds((ids) => (e.target.checked ? [...ids, r.id] : ids.filter((x) => x !== r.id)))
                          }
                        />
                        <span>{r.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
            )}
          </div>
        )}

        {error && <p className="form-error">{error}</p>}

        <footer className={`modal__footer ${existing ? "" : "modal__footer--end"}`}>
          {existing && (
            <Button variant="danger" type="button" onClick={() => setRemoving(true)}>
              Remove from event
            </Button>
          )}
          <div className="modal__footer-actions">
            {existing && cloudConfigured && (
              <Button
                variant="ghost"
                type="button"
                disabled={busy || !inviteEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail) || Boolean(emailClash)}
                onClick={() => void sendInvitationAgain()}
              >
                {invitationSent ? "Invitation submitted" : "Check invitation / add account"}
              </Button>
            )}
            <Button variant="ghost" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={!valid || (!existing && !isNew && !isExisting)}>
              {existing ? "Save changes" : !existing && cloudConfigured && inviteEmail ? "Add & send invitation" : "Add to event"}
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}
