import { useMemo } from "react";
import type { EventItem, TaskItem } from "../../data";
import { Avatar, Card, CardHeader, EmptyState, StatCard, Tag } from "../../components/ui";
import { IconClock, IconUsers } from "../../components/icons";
import { crewRows, crewStatusLabel, crewStatusTone, departmentOpenTasks, shiftLabel } from "./model";
import { useTeam } from "./store";

export function OverviewTab({ event, tasks }: { event: EventItem; tasks: TaskItem[] }) {
  const team = useTeam();
  const rows = useMemo(
    () => crewRows(event.id, team.crew, team.members, team.departments, team.roles),
    [event.id, team.crew, team.members, team.departments, team.roles],
  );
  const depts = team.departments.filter((d) => d.eventId === event.id).sort((a, b) => a.position - b.position);
  const eventTasks = tasks.filter((t) => t.eventId === event.id && !t.done);
  const unassigned = eventTasks.filter((t) => !t.memberId && !t.departmentId).length;
  const confirmed = rows.filter((r) => r.crew.status === "confirmed").length;
  const invited = rows.filter((r) => r.crew.status === "invited").length;
  const unavailable = rows.filter((r) => r.crew.status === "unavailable").length;
  const noDept = rows.filter((r) => !r.department).length;

  const schedule = [...rows].sort((a, b) => {
    if (a.crew.shiftStart && b.crew.shiftStart) return a.crew.shiftStart.localeCompare(b.crew.shiftStart);
    if (a.crew.shiftStart) return -1;
    if (b.crew.shiftStart) return 1;
    return a.member.name.localeCompare(b.member.name);
  });

  return (
    <section className="team-section" aria-label="Team overview">
      <div className="stat-grid">
        <StatCard label="On the crew" value={String(rows.length)} hint={`${confirmed} confirmed`} />
        <StatCard label="Not confirmed" value={String(invited)} hint={`${unavailable} unavailable`} />
        <StatCard label="Departments" value={String(depts.length)} hint={noDept ? `${noDept} people without one` : "Everyone has a department"} />
        <StatCard label="Open tasks" value={String(eventTasks.length)} hint={`${unassigned} unassigned`} />
      </div>

      <Card>
        <CardHeader title="Department coverage" subtitle="Who leads each area and how much work is open." />
        {depts.length === 0 ? (
          <EmptyState icon={<IconUsers size={22} />} title="No departments yet" hint="Add departments in the Departments tab to see coverage here." />
        ) : (
          <div className="team-table team-table--plain" role="table">
            <div className="team-table__head team-table__row--coverage" role="row">
              <span role="columnheader">Department</span>
              <span role="columnheader">People</span>
              <span role="columnheader">Coordinator</span>
              <span role="columnheader">Open tasks</span>
            </div>
            {depts.map((d) => {
              const people = rows.filter((r) => r.department?.id === d.id).length;
              const coord = team.members.find((m) => m.id === d.coordinatorId);
              return (
                <div className="team-table__row team-table__row--coverage" role="row" key={d.id}>
                  <span role="cell" className="person__name">{d.name}</span>
                  <span role="cell">{people}</span>
                  <span role="cell">
                    {coord ? coord.name : <span className="badge badge--warning">Not set</span>}
                  </span>
                  <span role="cell">{departmentOpenTasks(d, tasks, team.crew)}</span>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Crew schedule" subtitle="Working time and availability for everyone on this event." />
        {rows.length === 0 ? (
          <EmptyState icon={<IconClock size={22} />} title="No crew scheduled" hint="Add people in the Members tab and set their shift times." />
        ) : (
          <div className="team-table team-table--plain" role="table">
            <div className="team-table__head team-table__row--schedule" role="row">
              <span role="columnheader">Person</span>
              <span role="columnheader">Roles</span>
              <span role="columnheader">Department</span>
              <span role="columnheader">Working time</span>
              <span role="columnheader">Availability</span>
            </div>
            {schedule.map((r) => (
              <div className="team-table__row team-table__row--schedule" role="row" key={r.member.id}>
                <span role="cell" className="person">
                  <Avatar name={r.member.name} size="sm" />
                  <span className="person__text">
                    <span className="person__name">{r.member.name}</span>
                  </span>
                </span>
                <span role="cell" className="tag-list">
                  {r.roles.length ? r.roles.map((x) => <Tag key={x.id}>{x.name}</Tag>) : <span className="muted-text">No role</span>}
                </span>
                <span role="cell">{r.department?.name ?? <span className="muted-text">None</span>}</span>
                <span role="cell">{shiftLabel(r.crew.shiftStart, r.crew.shiftEnd)}</span>
                <span role="cell">
                  <span className={`badge badge--${crewStatusTone[r.crew.status]}`}>{crewStatusLabel[r.crew.status]}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {unassigned > 0 && (
        <p className="form-hint">
          {unassigned} open {unassigned === 1 ? "task has" : "tasks have"} no owner yet. Assign them in the Tasks tab.
        </p>
      )}
    </section>
  );
}
