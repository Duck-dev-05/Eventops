import { useMemo, useState } from "react";
import {
  formatDate,
  formatDay,
  type EventItem,
  type EventStatus,
} from "../data";
import {
  Avatar,
  Button,
  Card,
  ChipGroup,
  EmptyState,
  PageHeader,
  ProgressBar,
  SearchInput,
  StatusBadge,
  Tag,
} from "../components/ui";
import { IconCalendar, IconDots, IconLayoutGrid, IconList, IconMapPin, IconPlus } from "../components/icons";

type StatusFilter = "all" | EventStatus;
type SortKey = "date" | "name" | "attendees";
type LayoutMode = "grid" | "table";

interface Filters {
  query: string;
  status: StatusFilter;
  sort: SortKey;
}

function eventMatches(ev: EventItem, f: Filters): boolean {
  const q = f.query.trim().toLowerCase();
  if (
    q &&
    !ev.name.toLowerCase().includes(q) &&
    !ev.venue.toLowerCase().includes(q) &&
    !ev.city.toLowerCase().includes(q)
  ) {
    return false;
  }
  if (f.status !== "all" && ev.status !== f.status) return false;
  return true;
}

function sortEvents(list: EventItem[], sort: SortKey): EventItem[] {
  const copy = [...list];
  switch (sort) {
    case "date":
      return copy.sort((a, b) => b.date.localeCompare(a.date));
    case "name":
      return copy.sort((a, b) => a.name.localeCompare(b.name));
    case "attendees":
      return copy.sort((a, b) => b.attendees - a.attendees);
  }
}

export function Events({
  data,
  search,
  onSearch,
  embedded = false,
  onOpenEvent,
  onNewEvent,
}: {
  data: EventItem[];
  search: string;
  onSearch: (v: string) => void;
  embedded?: boolean;
  onOpenEvent: (id: string) => void;
  onNewEvent?: () => void;
}) {
  const [status, setStatus] = useState<StatusFilter>("all");
  const [sort, setSort] = useState<SortKey>("date");
  const [layout, setLayout] = useState<LayoutMode>("grid");

  const counts = useMemo(() => {
    const c: Record<StatusFilter, number> = { all: data.length, live: 0, upcoming: 0, draft: 0, completed: 0 };
    for (const ev of data) c[ev.status]++;
    return c;
  }, [data]);

  const visible = sortEvents(data.filter((ev) => eventMatches(ev, { query: search, status, sort })), sort);

  const body = (
    <Card className="table-card">
      <div className="table-toolbar">
        <ChipGroup<StatusFilter>
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All", count: counts.all },
            { value: "live", label: "Live", count: counts.live },
            { value: "upcoming", label: "Upcoming", count: counts.upcoming },
            { value: "draft", label: "Draft", count: counts.draft },
            { value: "completed", label: "Completed", count: counts.completed },
          ]}
        />
        <div className="table-toolbar__right">
          <SearchInput
            value={search}
            onChange={onSearch}
            placeholder="Search events, venues, cities…"
            className="table-toolbar__search"
          />
          <select
            className="sort-select"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            aria-label="Sort events"
          >
            <option value="date">Sort: Date</option>
            <option value="name">Sort: Name</option>
            <option value="attendees">Sort: Attendance</option>
          </select>
          <div className="chip-group" role="group" aria-label="Layout view">
            <button
              type="button"
              className={`chip ${layout === "grid" ? "chip--active" : ""}`}
              onClick={() => setLayout("grid")}
              aria-pressed={layout === "grid"}
              title="Card grid view"
            >
              <IconLayoutGrid size={13} />
              Cards
            </button>
            <button
              type="button"
              className={`chip ${layout === "table" ? "chip--active" : ""}`}
              onClick={() => setLayout("table")}
              aria-pressed={layout === "table"}
              title="Table view"
            >
              <IconList size={13} />
              Table
            </button>
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        data.length === 0 ? (
          <EmptyState
            icon={<IconCalendar size={22} />}
            title="No events yet"
            hint="Create your first event to start planning."
            action={
              onNewEvent && (
                <Button variant="primary" onClick={onNewEvent}>
                  <IconPlus size={14} />
                  New event
                </Button>
              )
            }
          />
        ) : (
          <EmptyState
            icon={<IconCalendar size={22} />}
            title="No events match your filters"
            hint="Try a different status or clear the search query."
          />
        )
      ) : layout === "grid" ? (
        <div className="event-cards-grid">
          {visible.map((ev) => {
            const fill = ev.capacity ? Math.min(1, ev.attendees / ev.capacity) : 0;
            const prep = ev.tasksTotal > 0 ? ev.tasksDone / ev.tasksTotal : 0;
            const day = formatDay(ev.date);
            return (
              <article
                key={ev.id}
                className={`event-card ${ev.status === "live" ? "event-card--live" : ""}`}
                onClick={() => onOpenEvent(ev.id)}
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && onOpenEvent(ev.id)}
                role="button"
              >
                <div className="event-card__top">
                  <div className="date-block">
                    <span className="date-block__day">{day.day}</span>
                    <span className="date-block__month">{day.month}</span>
                  </div>
                  <div className="event-card__headline">
                    <div className="event-card__badges">
                      <StatusBadge status={ev.status} />
                      <Tag tone="neutral">{ev.status === "live" ? "On site" : ev.status === "draft" ? "Planning" : "Ready"}</Tag>
                    </div>
                    <h3 className="event-card__title">{ev.name}</h3>
                    <p className="event-card__venue">
                      <IconMapPin size={12} />
                      <span>{ev.venue}{ev.city ? ` · ${ev.city}` : ""}</span>
                    </p>
                  </div>
                </div>

                <div className="event-card__metrics">
                  <div className="event-card__metric">
                    <div className="event-card__metric-head">
                      <span>Preparation</span>
                      <strong>{ev.tasksTotal > 0 ? `${Math.round(prep * 100)}%` : "Not started"}</strong>
                    </div>
                    <ProgressBar value={prep} tone={ev.status === "completed" ? "success" : "accent"} />
                  </div>
                  <div className="event-card__metric">
                    <div className="event-card__metric-head">
                      <span>Attendance</span>
                      <strong>{ev.attendees.toLocaleString()}/{ev.capacity.toLocaleString()}</strong>
                    </div>
                    <div className="cell-fill">
                      <span className="cell-fill__bar" style={{ width: `${fill * 100}%` }} />
                    </div>
                  </div>
                </div>

                <footer className="event-card__footer">
                  <div className="cell-owner">
                    <Avatar name={ev.owner} size="sm" />
                    <span>{ev.owner}</span>
                  </div>
                  <span className="event-card__time">{ev.time || "Time TBD"}</span>
                </footer>
              </article>
            );
          })}
        </div>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Event</th>
              <th>Date</th>
              <th>Status</th>
              <th className="col-progress">Prep progress</th>
              <th className="col-num">Attendance</th>
              <th>Owner</th>
              <th className="col-actions" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {visible.map((ev) => {
              const fill = ev.capacity ? ev.attendees / ev.capacity : 0;
              return (
                <tr
                  key={ev.id}
                  onClick={() => onOpenEvent(ev.id)}
                  tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && onOpenEvent(ev.id)}
                >
                  <td>
                    <div className="cell-event">
                      <span className="cell-event__name">{ev.name}</span>
                      <span className="cell-event__meta">
                        {ev.venue} · {ev.city}
                      </span>
                    </div>
                  </td>
                  <td>
                    <span className="cell-date">{formatDate(ev.date)}</span>
                    <span className="cell-sub">{ev.time}</span>
                  </td>
                  <td>
                    <StatusBadge status={ev.status} />
                  </td>
                  <td className="col-progress">
                    <div className="cell-progress">
                      {ev.tasksTotal > 0 ? (
                        <>
                          <ProgressBar value={ev.tasksDone / ev.tasksTotal} tone={ev.status === "completed" ? "success" : "accent"} />
                          <span className="cell-progress__label">{Math.round((ev.tasksDone / ev.tasksTotal) * 100)}%</span>
                        </>
                      ) : (
                        <span className="cell-sub">Not started</span>
                      )}
                    </div>
                  </td>
                  <td className="col-num">
                    <span className="cell-date">
                      {ev.attendees.toLocaleString()}
                      <span className="cell-num-total">/{ev.capacity.toLocaleString()}</span>
                    </span>
                    <div className="cell-fill">
                      <span className="cell-fill__bar" style={{ width: `${fill * 100}%` }} />
                    </div>
                  </td>
                  <td>
                    <div className="cell-owner">
                      <Avatar name={ev.owner} size="sm" />
                      <span>{ev.owner}</span>
                    </div>
                  </td>
                  <td className="col-actions">
                    <Tag tone="neutral">
                      {ev.status === "live" ? "On site" : ev.status === "draft" ? "Planning" : "Ready"}
                    </Tag>
                    <button
                      className="icon-btn icon-btn--ghost"
                      aria-label="More actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <IconDots size={16} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );

  if (embedded) return body;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Planning"
        title="Events"
        subtitle={`${data.length} events in the workspace`}
      />
      {body}
    </div>
  );
}
