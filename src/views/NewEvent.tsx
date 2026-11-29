import { useState, type FormEvent } from "react";
import type { EventItem } from "../data";
import { Button, Field, TextInput } from "../components/ui";
import { IconChevronRight } from "../components/icons";

interface NewEventProps {
  owner: string;
  onCancel: () => void;
  onCreate: (ev: EventItem) => Promise<boolean>;
}

export function NewEvent({ owner, onCancel, onCreate }: NewEventProps) {
  const [name, setName] = useState("");
  const [venue, setVenue] = useState("");
  const [city, setCity] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("18:00");
  const [capacity, setCapacity] = useState("150");
  const [saving, setSaving] = useState(false);

  const valid = name.trim() !== "" && venue.trim() !== "" && city.trim() !== "" && date !== "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    const saved = await onCreate({
      id: `ev-${Date.now()}`,
      name: name.trim(),
      date,
      time,
      venue: venue.trim(),
      city: city.trim(),
      status: "draft",
      attendees: 0,
      capacity: Math.max(1, Number(capacity) || 1),
      owner,
      tasksDone: 0,
      tasksTotal: 0,
    });
    if (!saved) setSaving(false);
  }

  return (
    <div className="page new-event">
      <header className="new-event__header">
        <button type="button" className="new-event__back" onClick={onCancel}>
          <IconChevronRight size={14} />
          Back
        </button>
        <h1 className="page__title">Create event</h1>
        <p className="page__subtitle">Add the basics. Crew, cues and displays can come later.</p>
      </header>

      <form className="card new-event__card" onSubmit={submit}>
        <Field label="Event name">
          <TextInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Spring Launch Keynote"
            autoFocus
          />
        </Field>

        <div className="new-event__grid">
          <Field label="Venue">
            <TextInput value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Venue name" />
          </Field>
          <Field label="City">
            <TextInput value={city} onChange={(e) => setCity(e.target.value)} placeholder="City" />
          </Field>
          <Field label="Date">
            <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Start time">
            <TextInput type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>

        <Field label="Expected capacity">
          <TextInput type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
        </Field>

        <footer className="new-event__footer">
          <span className="new-event__hint">{valid ? "" : "Name, venue, city and date are required."}</span>
          <div className="new-event__actions">
            <Button variant="ghost" type="button" onClick={onCancel}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={!valid || saving}>
              {saving ? "Saving…" : "Create event"}
            </Button>
          </div>
        </footer>
      </form>
    </div>
  );
}
