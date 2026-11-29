import { createContext, useContext, useEffect, useState } from "react";
import type { CrewAssignment, Department, TaskItem, TeamMember, TeamRole } from "../../data";
import type { DatabaseSnapshot } from "../../services/db";
import {
  deleteDepartmentRecord,
  deleteRoleRecord,
  removeCrewRecord,
  saveCrewRecord,
  saveDepartmentRecord,
  saveMemberRecord,
  saveRoleRecord,
} from "../../services/db";
import { newId, ownerCache } from "./model";

export interface TeamData {
  members: TeamMember[];
  departments: Department[];
  roles: TeamRole[];
  crew: CrewAssignment[];
}

export interface MemberInput {
  id?: string;
  name: string;
  email: string;
  phone: string;
  title: string;
}

export interface TeamActions {
  /** Saves a directory member. Returns the member id, or null when saving failed. */
  saveMember: (input: MemberInput) => Promise<string | null>;
  saveCrew: (crew: CrewAssignment) => Promise<boolean>;
  removeCrew: (eventId: string, memberId: string) => Promise<boolean>;
  saveDepartment: (dept: Department) => Promise<boolean>;
  deleteDepartment: (id: string) => Promise<boolean>;
  saveRole: (role: TeamRole) => Promise<boolean>;
  deleteRole: (id: string) => Promise<boolean>;
}

export type TeamContextValue = TeamData & TeamActions & { notify: (message: string) => void };

export const TeamContext = createContext<TeamContextValue | null>(null);

export function useTeam(): TeamContextValue {
  const value = useContext(TeamContext);
  if (!value) throw new Error("useTeam must be used inside TeamContext");
  return value;
}

const pick = (snap: DatabaseSnapshot): TeamData => ({
  members: snap.team,
  departments: snap.departments,
  roles: snap.roles,
  crew: snap.crew,
});

/** Runs a write. On failure, reports it through notify and returns false so the UI keeps the user's input. */
async function attempt(label: string, write: () => Promise<void>, notify: (msg: string) => void): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (err) {
    console.error(err);
    notify(`Could not ${label}. ${String(err)}`);
    return false;
  }
}

/**
 * Team state (members, departments, roles, crew) backed by the SQLite database.
 * patchTasks applies changes that removals cause to tasks (tasks live in App).
 */
export function useTeamStore(
  snapshot: DatabaseSnapshot,
  notify: (msg: string) => void,
  patchTasks: (fn: (t: TaskItem) => TaskItem) => void,
  logActivity: (eventId: string, action: string, target: string) => void,
): TeamContextValue {
  const [data, setData] = useState<TeamData>(() => pick(snapshot));

  // Re-sync when the database snapshot finishes loading.
  useEffect(() => {
    setData(pick(snapshot));
  }, [snapshot]);

  const saveMember: TeamActions["saveMember"] = async (input) => {
    const id = input.id ?? newId("u");
    const ok = await attempt("save the team member", () => saveMemberRecord({ ...input, id }), notify);
    if (!ok) return null;
    const fields = { name: input.name, email: input.email, phone: input.phone, title: input.title };
    setData((d) => ({
      ...d,
      members: d.members.some((m) => m.id === id)
        ? d.members.map((m) => (m.id === id ? { ...m, ...fields } : m))
        : [...d.members, { id, ...fields, events: 0, presence: "offline" }],
    }));
    return id;
  };

  const saveCrew: TeamActions["saveCrew"] = async (crew) => {
    const ok = await attempt("update the crew member", () => saveCrewRecord(crew), notify);
    if (ok) {
      const existing = data.crew.some((c) => c.eventId === crew.eventId && c.memberId === crew.memberId);
      setData((d) => ({
        ...d,
        crew: d.crew.some((c) => c.eventId === crew.eventId && c.memberId === crew.memberId)
          ? d.crew.map((c) => (c.eventId === crew.eventId && c.memberId === crew.memberId ? crew : c))
          : [...d.crew, crew],
      }));
      const name = data.members.find((m) => m.id === crew.memberId)?.name ?? "Team member";
      logActivity(crew.eventId, existing ? "updated the assignment for" : "added", name);
    }
    return ok;
  };

  const removeCrew: TeamActions["removeCrew"] = async (eventId, memberId) => {
    const ok = await attempt("remove them from the event", () => removeCrewRecord(eventId, memberId), notify);
    if (ok) {
      const name = data.members.find((m) => m.id === memberId)?.name ?? "Team member";
      logActivity(eventId, "removed from the event", name);
      setData((d) => ({ ...d, crew: d.crew.filter((c) => !(c.eventId === eventId && c.memberId === memberId)) }));
      // Mirrors crew_remove in the backend: the task falls back to its department, if it has one.
      patchTasks((t) =>
        t.eventId === eventId && t.memberId === memberId
          ? { ...t, memberId: null, assignee: ownerCache(null, t.departmentId, data.members, data.departments) }
          : t,
      );
    }
    return ok;
  };

  const saveDepartment: TeamActions["saveDepartment"] = async (dept) => {
    const ok = await attempt("save the department", () => saveDepartmentRecord(dept), notify);
    if (ok) {
      logActivity(dept.eventId, "saved department", dept.name);
      setData((d) => ({
        ...d,
        departments: d.departments.some((x) => x.id === dept.id)
          ? d.departments.map((x) => (x.id === dept.id ? dept : x))
          : [...d.departments, dept],
      }));
    }
    return ok;
  };

  const deleteDepartment: TeamActions["deleteDepartment"] = async (id) => {
    const ok = await attempt("delete the department", () => deleteDepartmentRecord(id), notify);
    if (ok) {
      const removed = data.departments.find((dept) => dept.id === id);
      if (removed) logActivity(removed.eventId, "deleted department", removed.name);
      setData((d) => ({
        ...d,
        departments: d.departments.filter((x) => x.id !== id),
        crew: d.crew.map((c) => (c.departmentId === id ? { ...c, departmentId: null } : c)),
      }));
      // Mirrors the backend: tasks assigned only to this department lose their owner.
      patchTasks((t) =>
        t.departmentId === id ? { ...t, departmentId: null, assignee: t.memberId ? t.assignee : "" } : t,
      );
    }
    return ok;
  };

  const saveRole: TeamActions["saveRole"] = async (role) => {
    const ok = await attempt("save the role", () => saveRoleRecord(role), notify);
    if (ok) {
      logActivity(role.eventId, "saved role", role.name);
      setData((d) => ({
        ...d,
        roles: d.roles.some((r) => r.id === role.id) ? d.roles.map((r) => (r.id === role.id ? role : r)) : [...d.roles, role],
      }));
    }
    return ok;
  };

  const deleteRole: TeamActions["deleteRole"] = async (id) => {
    const ok = await attempt("delete the role", () => deleteRoleRecord(id), notify);
    if (ok) {
      const removed = data.roles.find((role) => role.id === id);
      if (removed) logActivity(removed.eventId, "deleted role", removed.name);
      setData((d) => ({
        ...d,
        roles: d.roles.filter((r) => r.id !== id),
        crew: d.crew.map((c) => ({ ...c, roleIds: c.roleIds.filter((r) => r !== id) })),
      }));
    }
    return ok;
  };

  return { ...data, saveMember, saveCrew, removeCrew, saveDepartment, deleteDepartment, saveRole, deleteRole, notify };
}
