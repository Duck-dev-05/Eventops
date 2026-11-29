import {
  initials,
  type CrewAssignment,
  type CrewStatus,
  type Department,
  type TaskItem,
  type TaskProgress,
  type TeamMember,
  type TeamRole,
} from "../../data";

export const crewStatusLabel: Record<CrewStatus, string> = {
  confirmed: "Confirmed",
  invited: "Not confirmed",
  unavailable: "Unavailable",
};

export const crewStatusTone: Record<CrewStatus, string> = {
  confirmed: "success",
  invited: "warning",
  unavailable: "danger",
};

export const progressLabel: Record<TaskProgress, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
  blocked: "Blocked",
};

/** Starting points offered when an event has no departments or roles yet. Nothing is saved until the user picks them. */
export const SUGGESTED_DEPARTMENTS: { name: string; description: string }[] = [
  { name: "Organizing Committee", description: "Overall planning, decisions and sign-off." },
  { name: "Production", description: "Stage, sound, lighting and video set-up." },
  { name: "Stage Management", description: "Running the programme and cues on stage." },
  { name: "Technical", description: "Power, networking and technical equipment." },
  { name: "Media", description: "Photo, video and social coverage." },
  { name: "MC & Performance", description: "Hosts, speakers and performers." },
  { name: "Logistics", description: "Transport, catering, materials and venue access." },
  { name: "Guest Support", description: "Registration, hospitality and guest questions." },
];

export const SUGGESTED_ROLES: { name: string; responsibilities: string }[] = [
  { name: "Event Lead", responsibilities: "Owns the schedule and makes final calls on the day." },
  { name: "Check-in Staff", responsibilities: "Greets guests, checks tickets and hands out badges." },
  { name: "Stage Manager", responsibilities: "Keeps the programme on time and runs the cues." },
  { name: "Technical Operator", responsibilities: "Operates sound, lighting or video equipment." },
  { name: "Volunteer", responsibilities: "Helps guests find their way and supports other teams." },
];

/** Initials cache stored on tasks (e.g. "AM"). */
export function ownerInitials(name: string): string {
  return name.trim() ? initials(name.trim()) : "";
}

/** Human-readable owner of a task: the member, else the department, else "Unassigned". */
export function assigneeLabel(task: TaskItem, members: TeamMember[], departments: Department[]): string {
  if (task.memberId) return members.find((m) => m.id === task.memberId)?.name ?? "Unknown member";
  if (task.departmentId) {
    const dept = departments.find((d) => d.id === task.departmentId);
    return dept ? `${dept.name} team` : "Unknown department";
  }
  return "Unassigned";
}

/** Initials cache for a task owner. Members take priority over departments. */
export function ownerCache(
  memberId: string | null,
  departmentId: string | null,
  members: TeamMember[],
  departments: Department[],
): string {
  if (memberId) return ownerInitials(members.find((m) => m.id === memberId)?.name ?? "");
  if (departmentId) return ownerInitials(departments.find((d) => d.id === departmentId)?.name ?? "");
  return "";
}

/** Encodes the owner for a <select>: "m:<memberId>", "d:<departmentId>" or "". */
export const ownerValue = (memberId: string | null, departmentId: string | null) =>
  memberId ? `m:${memberId}` : departmentId ? `d:${departmentId}` : "";

export function parseOwnerValue(value: string): { memberId: string | null; departmentId: string | null } {
  if (value.startsWith("m:")) return { memberId: value.slice(2), departmentId: null };
  if (value.startsWith("d:")) return { memberId: null, departmentId: value.slice(2) };
  return { memberId: null, departmentId: null };
}

export interface CrewRow {
  crew: CrewAssignment;
  member: TeamMember;
  department: Department | null;
  roles: TeamRole[];
}

/** Crew of one event joined with their member record, department and roles. Sorted by name. */
export function crewRows(
  eventId: string,
  crew: CrewAssignment[],
  members: TeamMember[],
  departments: Department[],
  roles: TeamRole[],
): CrewRow[] {
  return crew
    .filter((c) => c.eventId === eventId)
    .flatMap((c) => {
      const member = members.find((m) => m.id === c.memberId);
      if (!member) return [];
      return [
        {
          crew: c,
          member,
          department: departments.find((d) => d.id === c.departmentId) ?? null,
          roles: c.roleIds.flatMap((id) => roles.filter((r) => r.id === id)),
        },
      ];
    })
    .sort((a, b) => a.member.name.localeCompare(b.member.name));
}

/** Open tasks owned by a department, directly or through a member who is in it. */
export function departmentOpenTasks(dept: Department, tasks: TaskItem[], crew: CrewAssignment[]): number {
  return tasks.filter((t) => {
    if (t.done || t.eventId !== dept.eventId) return false;
    if (t.departmentId === dept.id) return true;
    if (!t.memberId) return false;
    return crew.some((c) => c.eventId === dept.eventId && c.memberId === t.memberId && c.departmentId === dept.id);
  }).length;
}

/** Working time, e.g. "Sat, Dec 6, 18:00–23:00". Returns "Not set" when no start time exists. */
export function shiftLabel(start: string, end: string): string {
  if (!start) return "Not set";
  const s = new Date(start);
  const day = s.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const time = (d: Date) => d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  if (!end) return `${day}, ${time(s)}`;
  const e = new Date(end);
  if (s.toDateString() === e.toDateString()) return `${day}, ${time(s)}–${time(e)}`;
  const endDay = e.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return `${day}, ${time(s)} – ${endDay}, ${time(e)}`;
}

/** Random id with a readable prefix, e.g. newId("dept") -> "dept-3f9a12bc". */
export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}
