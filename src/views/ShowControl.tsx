import { useEffect, useRef, useState, type FormEvent } from "react";
import { type CueItem, type CueStatus } from "../data";
import { useData } from "../DataContext";
import { Button, Card, CardHeader, ConfirmDialog, Field, Modal, PageHeader, Select, Tag, TextInput } from "../components/ui";
import { IconChevronDown, IconChevronUp, IconClock, IconEdit, IconPlus } from "../components/icons";
import { printElementAsPdf } from "../services/print";
import { CUE_CLOCK_STORAGE_KEY, elapsedCueSeconds, parseCueClock, serializeCueClock } from "../services/cue-clock";

const statusLabel: Record<CueStatus, string> = {
  done: "Done",
  next: "Next",
  queued: "Queued",
};

function formatElapsed(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

interface CueRowProps {
  cue: CueItem;
  mediaName: string;
  index: number;
  total: number;
  onEdit: () => void;
  onMove: (toIndex: number) => void;
  onDragStart: (id: string) => void;
  onDrop: (toIndex: number) => void;
  onDragEnd: () => void;
}

function CueRow({ cue, mediaName, index, total, onEdit, onMove, onDragStart, onDrop, onDragEnd }: CueRowProps) {
  const movable = cue.status === "queued";
  return (
    <tr
      className={`${cue.status === "next" ? "cue-row--next" : ""} ${movable ? "cue-row--movable" : ""}`}
      draggable={movable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", cue.id);
        onDragStart(cue.id);
      }}
      onDragOver={(e) => {
        if (movable) e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(index);
      }}
      onDragEnd={onDragEnd}
    >
      <td><span className="cue-id">{cue.cue}</span></td>
      <td><span className="cell-event__name">{cue.segment}</span></td>
      <td><span className="cell-date">{cue.duration}</span></td>
      <td>
        <Tag tone={cue.status === "next" ? "medium" : cue.status === "done" ? "low" : "neutral"}>
          {statusLabel[cue.status]}
        </Tag>
      </td>
      <td><span className="cell-date">{cue.owner}</span></td>
      <td><span className="cell-date">{mediaName || "—"}</span></td>
      <td className="col-actions">
        {movable && (
          <>
            <button className="btn btn--ghost" onClick={() => onMove(index - 1)} disabled={index === 0} aria-label={`Move cue ${cue.cue} up`}>
              <IconChevronUp size={14} />
            </button>
            <button className="btn btn--ghost" onClick={() => onMove(index + 1)} disabled={index === total - 1} aria-label={`Move cue ${cue.cue} down`}>
              <IconChevronDown size={14} />
            </button>
          </>
        )}
        <button className="btn btn--ghost" onClick={onEdit} aria-label={`Edit cue ${cue.cue}`}>
          <IconEdit size={14} />
        </button>
      </td>
    </tr>
  );
}

const cueStatusOptions: { value: CueStatus; label: string }[] = [
  { value: "queued", label: "Queued" },
  { value: "next", label: "Next (on standby)" },
  { value: "done", label: "Done" },
];

function CueEditor({ cue, onSave, onClose }: { cue: CueItem | null; onSave: (cue: CueItem) => Promise<boolean>; onClose: () => void }) {
  const { mediaAssets } = useData();
  const playableAssets = mediaAssets.filter((asset) => asset.status === "ready" && (asset.kind !== "document" || asset.name.toLowerCase().endsWith(".pdf")));
  const assetOptions = [{ value: "", label: "No linked media" }, ...playableAssets.map((asset) => ({ value: asset.id, label: `${asset.name} · ${asset.kind}` }))];
  const [draft, setDraft] = useState<CueItem>(cue ?? { id: `cue-${crypto.randomUUID()}`, cue: "", segment: "", duration: "", status: "queued", owner: "", mediaAssetId: null });
  const [saving, setSaving] = useState(false);
  const valid = draft.cue.trim() !== "" && draft.segment.trim() !== "";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    const ok = await onSave({ ...draft, cue: draft.cue.trim(), segment: draft.segment.trim(), duration: draft.duration.trim(), owner: draft.owner.trim() });
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <Modal title={cue ? "Edit cue" : "Add cue"} subtitle="Cues run in the order they were added." onClose={onClose}>
      <form className="modal__form" onSubmit={submit}>
        <Field label="Cue ID">
          <TextInput value={draft.cue} onChange={(e) => setDraft({ ...draft, cue: e.target.value })} placeholder="e.g. Q12" autoFocus />
        </Field>
        <Field label="Segment">
          <TextInput value={draft.segment} onChange={(e) => setDraft({ ...draft, segment: e.target.value })} placeholder="e.g. Opening video" />
        </Field>
        <Field label="Planned duration">
          <TextInput value={draft.duration} onChange={(e) => setDraft({ ...draft, duration: e.target.value })} placeholder="e.g. 00:05:00" />
        </Field>
        <Field label="Owner">
          <TextInput value={draft.owner} onChange={(e) => setDraft({ ...draft, owner: e.target.value })} placeholder="Who runs this cue" />
        </Field>
        <Field label="Audience media">
          <Select value={draft.mediaAssetId ?? ""} options={assetOptions} onChange={(v) => setDraft({ ...draft, mediaAssetId: v || null })} />
        </Field>
        <Field label="Status">
          <Select value={draft.status} options={cueStatusOptions} onChange={(v) => setDraft({ ...draft, status: v as CueStatus })} />
        </Field>
        <footer className="modal__footer">
          <span />
          <div className="modal__footer-actions">
            <Button variant="ghost" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={!valid || saving}>
              {cue ? "Save" : "Add cue"}
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}

export function ShowControl({
  cues: run,
  onGo,
  onSaveCue,
  onMoveCue,
  audienceOffline = false,
}: {
  cues: CueItem[];
  onGo: () => Promise<boolean>;
  onSaveCue: (cue: CueItem) => Promise<boolean>;
  onMoveCue: (id: string, toIndex: number) => Promise<boolean>;
  audienceOffline?: boolean;
}) {
  const { mediaAssets } = useData();
  const [confirmGo, setConfirmGo] = useState(false);
  const [editing, setEditing] = useState<CueItem | "new" | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [clockRecord, setClockRecord] = useState(() => parseCueClock(localStorage.getItem(CUE_CLOCK_STORAGE_KEY)));
  const [elapsed, setElapsed] = useState(() => clockRecord ? elapsedCueSeconds(clockRecord.startedAt, Date.now()) : 0);
  const [busy, setBusy] = useState(false);
  const rundownRef = useRef<HTMLDivElement>(null);
  const hasCues = run.length > 0;
  const live = run.find((cue) => cue.status === "next");
  const complete = hasCues && !live && run.every((cue) => cue.status === "done");
  const onAir = hasCues && Boolean(live) && clockRecord?.cueId === live?.id;

  useEffect(() => {
    if (hasCues && (!live || clockRecord?.cueId !== live.id)) {
      if (clockRecord) localStorage.removeItem(CUE_CLOCK_STORAGE_KEY);
      if (clockRecord) setClockRecord(null);
      setElapsed(0);
      return;
    }
    if (!clockRecord || !live || clockRecord.cueId !== live.id) {
      setElapsed(0);
      return;
    }
    const update = () => setElapsed(elapsedCueSeconds(clockRecord.startedAt, Date.now()));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [clockRecord, hasCues, live?.id]);

  function exportRundownPdf() {
    if (!rundownRef.current) return;
    printElementAsPdf(rundownRef.current, "eventops-show-control-rundown");
  }

  async function go() {
    if (!live || busy) return;
    setBusy(true);
    const advanced = await onGo();
    if (advanced) {
      const nextCue = run.slice(run.findIndex((cue) => cue.id === live.id) + 1).find((cue) => cue.status === "queued");
      if (nextCue) {
        const record = { cueId: nextCue.id, startedAt: Date.now() };
        localStorage.setItem(CUE_CLOCK_STORAGE_KEY, serializeCueClock(record));
        setClockRecord(record);
        setElapsed(0);
      } else {
        localStorage.removeItem(CUE_CLOCK_STORAGE_KEY);
        setClockRecord(null);
        setElapsed(0);
      }
    }
    setBusy(false);
  }

  // GO asks first when no audience display is connected, so the cue is not advanced unseen by the audience.
  function requestGo() {
    if (!live || busy) return;
    if (audienceOffline) setConfirmGo(true);
    else void go();
  }

  // Space fires GO from anywhere on the page, except while focus is in a form control or button.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== " " || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, button, a, [contenteditable]")) return;
      if (!live || busy) return;
      event.preventDefault();
      requestGo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="page">
      <PageHeader
        eyebrow="Production"
        title="Show Control"
        subtitle={hasCues ? "Main stage rundown" : "No active rundown"}
        actions={hasCues ? <div className="page__actions"><Button variant="secondary" onClick={exportRundownPdf}>Export PDF</Button></div> : undefined}
      />

      <Card className={`sc-strip ${!hasCues ? "sc-strip--empty" : ""}`}>
        <div className="sc-strip__clock">
          <span className={`sc-strip__badge ${onAir ? "sc-strip__badge--live" : "sc-strip__badge--standby"}`}>
            {complete ? "Complete" : onAir ? "On air" : "Standby"}
          </span>
          <div>
            <span className="master-clock">{formatElapsed(hasCues ? elapsed : 0)}</span>
            <p className="sc-strip__meta">{onAir ? "Elapsed since last GO · this device only" : "Show clock · this device only"}</p>
          </div>
        </div>
        <div className="sc-strip__next">
          <p className="sc-strip__meta">Standby</p>
          <span className="sc-strip__cue">
            {live ? `${live.cue} — ${live.segment}` : complete ? "Rundown complete" : hasCues ? "No cue on standby" : "No cues loaded"}
          </span>
        </div>
        <button className="btn btn--primary btn--go" onClick={requestGo} disabled={!live || busy} title="Space">
          {busy ? "…" : "GO"}
        </button>
      </Card>

      <div className="show-control-print" ref={rundownRef}>
        <header className="schedule-print-header">
          <h1>EventOps · Show Control</h1>
          <p>Rundown exported {new Date().toLocaleString()}</p>
          <h2>Rundown</h2>
        </header>
      <Card>
        <CardHeader
          title="Rundown"
          subtitle={hasCues ? `${run.filter((cue) => cue.status === "done").length} of ${run.length} cues played` : "0 of 0 cues played"}
          action={
            <Button variant="secondary" onClick={() => setEditing("new")}>
              <IconPlus size={14} />
              Add cue
            </Button>
          }
        />
        {hasCues ? (
          <table className="table">
            <thead>
              <tr><th>Cue</th><th>Segment</th><th>Duration</th><th>Status</th><th>Owner</th><th>Audience media</th><th className="col-actions" /></tr>
            </thead>
            <tbody>
              {run.map((cue, index) => (
                <CueRow
                  key={cue.id}
                  cue={cue}
                  mediaName={mediaAssets.find((asset) => asset.id === cue.mediaAssetId)?.name ?? ""}
                  index={index}
                  total={run.length}
                  onEdit={() => setEditing(cue)}
                  onMove={(toIndex) => void onMoveCue(cue.id, toIndex)}
                  onDragStart={setDragId}
                  onDragEnd={() => setDragId(null)}
                  onDrop={(toIndex) => {
                    if (dragId) void onMoveCue(dragId, toIndex);
                    setDragId(null);
                  }}
                />
              ))}
            </tbody>
          </table>
        ) : (
          <div className="sc-empty">
            <IconClock size={18} />
            <div>
              <strong>No cues in the rundown</strong>
              <p>Add the first cue to build the rundown. GO stays disabled until a cue is on standby.</p>
            </div>
          </div>
        )}
      </Card>
      </div>

      {editing && <CueEditor cue={editing === "new" ? null : editing} onSave={onSaveCue} onClose={() => setEditing(null)} />}

      {confirmGo && (
        <ConfirmDialog
          title="Audience output is not ready"
          message="The selected output display is disconnected or the audience window is closed. GO will still advance the rundown, but no media will be shown to the audience."
          confirmLabel="GO anyway"
          onConfirm={() => {
            setConfirmGo(false);
            void go();
          }}
          onCancel={() => setConfirmGo(false)}
        />
      )}

      {hasCues && (
        <p className="sc-hint">
          <IconClock size={14} />
          Drag queued cues or use the arrows to reorder; played and standby cues stay in place. Durations are planned segments — actual stage time is tracked by the master clock.
        </p>
      )}
    </div>
  );
}
