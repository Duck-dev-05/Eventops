import type { EventItem, TaskItem } from "../data";
import { Button, PageHeader } from "../components/ui";
import { IconPlus } from "../components/icons";
import { Events } from "./Events";
import { Tasks } from "./Tasks";
import { Team } from "./Team";

export type WorkspaceTab = "events" | "tasks" | "team";

const tabs: { id: WorkspaceTab; label: string }[] = [
  { id: "events", label: "Events" },
  { id: "tasks", label: "Tasks" },
  { id: "team", label: "Team" },
];

export function Workspace({
  tab,
  onTabChange,
  data,
  taskData,
  onUpdateTask,
  search,
  onSearch,
  onNewEvent,
  openEventId,
  onOpenEvent,
}: {
  openEventId?: string | null;
  onOpenEvent: (id: string) => void;
  onNewEvent: () => void;
  tab: WorkspaceTab;
  onTabChange: (t: WorkspaceTab) => void;
  data: EventItem[];
  taskData: TaskItem[];
  onUpdateTask: (next: TaskItem) => void;
  search: string;
  onSearch: (v: string) => void;
}) {
  const openTasks = taskData.filter((t) => !t.done).length;
  const liveCount = data.filter((e) => e.status === "live").length;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Planning"
        title="Event Workspace"
        subtitle={`${data.length} event${data.length === 1 ? "" : "s"} · ${liveCount} live · ${openTasks} open task${openTasks === 1 ? "" : "s"}`}
        actions={
          <Button variant="primary" onClick={onNewEvent}>
            <IconPlus size={14} />
            New event
          </Button>
        }
      />

      <div className="tab-bar" role="tablist" aria-label="Event workspace sections">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={`tab ${tab === t.id ? "tab--active" : ""}`}
            onClick={() => onTabChange(t.id)}
          >
            {t.label}
            {t.id === "events" && <span className="tab__count">{data.length}</span>}
            {t.id === "tasks" && openTasks > 0 && <span className="tab__count">{openTasks}</span>}
          </button>
        ))}
      </div>

      {tab === "events" && <Events embedded data={data} search={search} onSearch={onSearch} onOpenEvent={onOpenEvent} onNewEvent={onNewEvent} />}
      {tab === "tasks" && <Tasks embedded data={taskData} events={data} onUpdate={onUpdateTask} />}
      {tab === "team" && <Team events={data} tasks={taskData} openEventId={openEventId} />}
    </div>
  );
}
