import { useEffect, useState } from "react";
import type { EventItem, TaskItem } from "../data";
import { formatDate } from "../data";
import { EmptyState, Field, Select } from "../components/ui";
import { IconCalendar, IconMapPin, IconUsers } from "../components/icons";
import { DepartmentsTab } from "./team/DepartmentsTab";
import { MembersTab } from "./team/MembersTab";
import { OverviewTab } from "./team/OverviewTab";
import { RolesTab } from "./team/RolesTab";

type TeamTab = "members" | "departments" | "roles" | "overview";

const tabs: { id: TeamTab; label: string }[] = [
  { id: "members", label: "Team Members" },
  { id: "departments", label: "Departments" },
  { id: "roles", label: "Roles & Responsibilities" },
  { id: "overview", label: "Team Overview" },
];

/** Team area of the Event Workspace. Everything is scoped to the selected event. */
export function Team({
  events,
  tasks,
  openEventId,
}: {
  events: EventItem[];
  tasks: TaskItem[];
  openEventId?: string | null;
}) {
  const [eventId, setEventId] = useState<string>(openEventId ?? events[0]?.id ?? "");
  const [tab, setTab] = useState<TeamTab>("members");

  useEffect(() => {
    if (openEventId) setEventId(openEventId);
  }, [openEventId]);

  const event = events.find((e) => e.id === eventId) ?? events[0];

  if (!event) {
    return (
      <EmptyState
        icon={<IconUsers size={22} />}
        title="Create an event first"
        hint="Team members, departments and roles belong to an event. Create one in the Events tab."
      />
    );
  }

  return (
    <section className="team">
      <div className="team__event">
        <Field label="Event">
          <Select value={event.id} onChange={setEventId} options={events.map((e) => ({ value: e.id, label: e.name }))} />
        </Field>
        <p className="team__event-meta">
          <span>
            <IconCalendar size={14} /> {formatDate(event.date)}
          </span>
          {event.venue && (
            <span>
              <IconMapPin size={14} /> {event.venue}
            </span>
          )}
        </p>
      </div>

      <div className="tab-bar tab-bar--sub" role="tablist" aria-label="Team sections">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={`tab ${tab === t.id ? "tab--active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "members" && <MembersTab event={event} />}
      {tab === "departments" && <DepartmentsTab event={event} tasks={tasks} />}
      {tab === "roles" && <RolesTab event={event} />}
      {tab === "overview" && <OverviewTab event={event} tasks={tasks} />}
    </section>
  );
}
