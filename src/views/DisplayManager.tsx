import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { type DisplayDevice } from "../data";
import { type OutputTargets } from "./dashboard/model";
import { Button, Card, CardHeader, Modal, PageHeader, Tag } from "../components/ui";
import { IconAlert, IconCast, IconMonitor, IconRefresh, IconX } from "../components/icons";
import { captureNativeDisplay, type ScreenCapture } from "../services/displays";

type TabId = "displays" | "output" | "test";

const tabs: { id: TabId; label: string }[] = [
  { id: "displays", label: "Displays" },
  { id: "output", label: "Output" },
  { id: "test", label: "Screen Test" },
];

/* ============================== Displays tab ============================== */

function parseResolution(value: string) {
  const [w, h] = (value.match(/\d+/g) ?? []).map(Number);
  return { w: w || 16, h: h || 9 };
}

function displayLabel(display: DisplayDevice) {
  return `Display ${display.order}`;
}

/** Draws each display where Windows places it, at its real size relative to the desktop. */
function ArrangeMap({
  displays,
  selectedId,
  onSelect,
  thumbs,
}: {
  displays: DisplayDevice[];
  selectedId: string;
  onSelect: (id: string) => void;
  thumbs: Record<string, string>;
}) {
  // Percent positions are relative to the whole desktop, so the desktop aspect ratio can be derived
  // from any display: monitor aspect × (height% / width%).
  const anchor = [...displays].sort((a, b) => b.pos.w - a.pos.w)[0];
  const res = parseResolution(anchor?.resolution ?? "");
  const aspect = anchor?.pos.w && anchor?.pos.h ? (res.w / res.h) * (anchor.pos.h / anchor.pos.w) : 16 / 9;

  return (
    <div className="desk-stage">
      <div className="desk" style={{ aspectRatio: String(aspect), width: `min(100%, ${Math.round(aspect * 240)}px)` }}>
        {displays.map((d) => {
          const off = d.connection === "disconnected";
          return (
            <button
              key={d.id}
              className={`desk-screen ${off ? "desk-screen--off" : ""} ${selectedId === d.id ? "desk-screen--sel" : ""} ${thumbs[d.id] && !off ? "desk-screen--live" : ""}`}
              style={{ left: `${d.pos.x}%`, top: `${d.pos.y}%`, width: `${d.pos.w}%`, height: `${d.pos.h}%` }}
              onClick={() => onSelect(d.id)}
              title={`${displayLabel(d)} · ${d.resolution} @ ${d.refresh} Hz`}
            >
              {thumbs[d.id] && !off && <img className="desk-screen__thumb" src={thumbs[d.id]} alt="" />}
              <span className="desk-screen__panel">
                <span className="desk-screen__top">
                  <span className="desk-screen__num">{d.order}</span>
                  {d.isPrimary && <span className="desk-screen__badge">Primary</span>}
                </span>
                <span>
                  <span className="desk-screen__label">{displayLabel(d)}</span>
                  <span className="desk-screen__res">{d.resolution}</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DisplayCard({ d }: { d: DisplayDevice }) {
  const [capture, setCapture] = useState<ScreenCapture | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  async function captureScreen() {
    setCapturing(true);
    setCaptureError(null);
    try {
      setCapture(await captureNativeDisplay(d.id));
    } catch (error) {
      setCaptureError(error instanceof Error ? error.message : String(error));
    } finally {
      setCapturing(false);
    }
  }

  return (
    <>
    <Card className={`display-card ${d.connection === "connected" ? "" : "display-card--disconnected"}`}>
      <div className="display-card__head">
        <IconMonitor size={18} className="display-card__icon" />
        <div className="display-card__title">
          <span className="display-card__name">{displayLabel(d)}</span>
          <span className="display-card__key">{d.isPrimary ? "Primary display" : "Connected display"}</span>
        </div>
        <div className="display-card__badges">
          {d.isPrimary && <Tag tone="medium">Primary</Tag>}
          <span className={`badge ${d.connection === "connected" ? "badge--success" : "badge--draft"}`}>
            {d.connection === "connected" ? "Connected" : "Disconnected"}
          </span>
        </div>
      </div>

      <div className="display-card__info">
        <div className="display-info">
          <span className="display-info__label">Resolution</span>
          <span className="display-info__value">{d.resolution}</span>
        </div>
        <div className="display-info">
          <span className="display-info__label">Refresh rate</span>
          <span className="display-info__value">{d.refresh} Hz</span>
        </div>
        <div className="display-info">
          <span className="display-info__label">Orientation</span>
          <span className="display-info__value" style={{ textTransform: "capitalize" }}>
            {d.orientation}
          </span>
        </div>
        <div className="display-info">
          <span className="display-info__label">Scaling</span>
          <span className="display-info__value">{d.scale}%</span>
        </div>
      </div>

      <details className="display-card__details">
        <summary>Technical details</summary>
        <div className="display-card__details-body">
          <div><span className="display-info__label">Detected monitor</span><span>{d.name}</span></div>
          <div><span className="display-info__label">Windows device path</span><code>{d.deviceKey}</code></div>
          <div><span className="display-info__label">Supported resolutions</span><span className="display-card__modes">{d.supportedResolutions.join(" · ")}</span></div>
          <div><span className="display-info__label">Supported refresh rates</span><span className="display-card__modes">{d.supportedRefreshRates.map((r) => `${r} Hz`).join(" · ")}</span></div>
          <p className={`display-card__note ${d.adjustable ? "" : "display-card__note--ro"}`}>{d.note}</p>
        </div>
      </details>
      <div className="display-card__actions">
        <Button variant="secondary" onClick={() => void captureScreen()} disabled={capturing}>
          <IconMonitor size={14} /> {capturing ? "Capturing screen…" : "Capture current screen"}
        </Button>
        <span>One-time local preview · not saved or uploaded</span>
      </div>
    </Card>
    {captureError && <Modal title="Screen capture unavailable" subtitle={displayLabel(d)} onClose={() => setCaptureError(null)}><p className="screen-capture__error" role="alert">{captureError}</p><p className="screen-capture__privacy">Windows may block protected content or desktop capture in some sessions.</p></Modal>}
    {capture && <Modal title={displayLabel(d)} subtitle={`Current screen · ${capture.width} × ${capture.height} · captured locally`} onClose={() => setCapture(null)} wide><div className="screen-capture"><img src={capture.dataUrl} alt={`Current content shown on ${displayLabel(d)}`} /><p>Captured only when you clicked the button. This preview is held in memory and is not uploaded or saved.</p></div></Modal>}
    </>
  );
}

function DisplaysTab({
  displays,
  scanning,
  lastDetected,
  detectionError,
  onRefresh,
}: {
  displays: DisplayDevice[];
  scanning: boolean;
  lastDetected: string;
  detectionError: string | null;
  onRefresh: () => void;
}) {
  const [selectedId, setSelectedId] = useState(displays[0]?.id ?? "");
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  // Arrangement tiles show what each connected display is showing: sweep captures every few seconds.
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    const ids = displays.filter((d) => d.connection === "connected").map((d) => d.id);
    if (!ids.length) return;
    let cancelled = false;
    let timer = 0;
    async function sweep() {
      for (const id of ids) {
        if (cancelled) return;
        try {
          const frame = await captureNativeDisplay(id);
          if (!cancelled) setThumbs((current) => ({ ...current, [id]: frame.dataUrl }));
        } catch {
          // Keep the last thumbnail; the live view below reports errors.
        }
      }
      if (!cancelled) timer = window.setTimeout(() => void sweep(), 4000);
    }
    void sweep();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [displays]);

  const connected = displays.filter((d) => d.connection === "connected").length;

  useEffect(() => {
    if (!displays.some((display) => display.id === selectedId)) setSelectedId(displays[0]?.id ?? "");
  }, [displays, selectedId]);

  return (
    <>
      <Card className="table-card">
        <div className="table-toolbar">
          <span className="table-toolbar__info">
            {connected} of {displays.length} displays connected
            <span className="table-toolbar__dot">·</span>
            {lastDetected}
            <span className="table-toolbar__dot">·</span>
            Windows display API
          </span>
          <div className="table-toolbar__right">
            <button className="btn btn--secondary" onClick={onRefresh} disabled={scanning}>
              <IconRefresh size={14} className={scanning ? "spin" : ""} />
              {scanning ? "Scanning…" : "Refresh displays"}
            </button>
          </div>
        </div>

        {detectionError && <div className="dm-alert" role="alert"><IconAlert size={16} /><div><span className="dm-alert__title">Display detection failed</span><span className="dm-alert__desc">{detectionError}</span></div></div>}
        {displays.length ? (
          <div className="dm-section">
            <Card className="dm-inner-card">
              <CardHeader title="Arrangement" subtitle="Click a display to see what it is showing, live" />
              <ArrangeMap displays={displays} selectedId={selectedId} onSelect={setSelectedId} thumbs={thumbs} />
            </Card>

            <div className="display-grid">
              {displays.map((d) => <DisplayCard key={d.id} d={d} />)}
            </div>
          </div>
        ) : !detectionError ? (
          <div className="dm-empty" role="status"><IconMonitor size={24} /><strong>{scanning ? "Checking displays…" : "No displays detected"}</strong><span>{scanning ? "Querying the Windows display API." : "Connect a monitor or projector, then refresh to check again."}</span></div>
        ) : null}
      </Card>
    </>
  );
}

/* ============================== Output tab ============================== */

function OutputPicker({
  title,
  subtitle,
  displays,
  value,
  onChange,
  allowDisconnected = false,
  live = false,
}: {
  title: string;
  subtitle: string;
  displays: DisplayDevice[];
  value: string | null;
  onChange: (id: string) => void;
  allowDisconnected?: boolean;
  live?: boolean;
}) {
  const list = displays.filter((d) => allowDisconnected || d.connection === "connected");
  return (
    <Card className={`output-pane ${live ? "output-pane--live" : ""}`}>
      <CardHeader title={title} subtitle={subtitle} />
      <div className="output-pane__list">
        {list.map((d) => (
          <button
            key={d.id}
            className={`radio-row ${value === d.id ? "radio-row--active" : ""} ${
              d.connection === "disconnected" ? "radio-row--off" : ""
            }`}
            onClick={() => d.connection === "connected" && onChange(d.id)}
            disabled={d.connection === "disconnected"}
          >
            <span className={`radio-dot ${value === d.id ? "radio-dot--on" : ""}`} />
            <div className="radio-row__main">
              <span className="radio-row__name">{displayLabel(d)}</span>
              <span className="radio-row__meta">
                {d.resolution} @ {d.refresh} Hz
              </span>
            </div>
            {d.isPrimary && <Tag tone="medium">Primary</Tag>}
          </button>
        ))}
      </div>
    </Card>
  );
}

function OutputTab({
  displays,
  output,
  setOutput,
  onOpenAudience,
}: {
  displays: DisplayDevice[];
  output: OutputTargets;
  setOutput: Dispatch<SetStateAction<OutputTargets>>;
  onOpenAudience: (display: DisplayDevice) => Promise<void>;
}) {
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const { liveId, previewId } = output;
  const setLiveId = (id: string) => setOutput((o) => ({ ...o, liveId: id }));
  const setPreviewId = (id: string) => setOutput((o) => ({ ...o, previewId: id }));

  const live = displays.find((d) => d.id === liveId) ?? null;
  const liveConnected = live?.connection === "connected";

  return (
    <>
      {live && !liveConnected && (
        <div className="dm-alert">
          <IconAlert size={16} />
          <div>
            <span className="dm-alert__title">Live output display is disconnected</span>
            <span className="dm-alert__desc">
              {displayLabel(live)} went offline. Reconnect it, refresh the list, and reopen audience output.
            </span>
          </div>
        </div>
      )}

      <div className="output-grid">
        <OutputPicker
          title="Operator preview"
          subtitle="Private — visible to the operator only"
          displays={displays}
          value={previewId}
          onChange={setPreviewId}
        />
        <OutputPicker
          title="Live audience output"
          subtitle="Shown to the audience on the selected display"
          displays={displays}
          value={liveId}
          onChange={setLiveId}
          live
        />
      </div>

      <Card className="output-status">
        <div className="output-status__row">
          <span className={`badge ${liveConnected ? "badge--success" : "badge--warning"}`}>
            {liveConnected ? "Ready" : "Held — output offline"}
          </span>
          <span className="output-status__text">
            {live ? (
              <>
                Live output: <strong>{displayLabel(live)}</strong> · {live.resolution} @ {live.refresh} Hz
              </>
            ) : (
              "No live output selected"
            )}
          </span>
        </div>
        <div className="output-status__controls">
          <p className="output-status__hint">
            Cue-linked media goes live when you press GO. The operator preview stays private.
          </p>
          <Button
            variant="primary"
            disabled={!liveConnected || launching}
            onClick={async () => {
              if (!live) return;
              setLaunchError(null);
              setLaunching(true);
              try { await onOpenAudience(live); }
              catch (error) { setLaunchError(error instanceof Error ? error.message : String(error)); }
              finally { setLaunching(false); }
            }}
          >
            <IconCast size={14} /> {launching ? "Opening…" : "Open audience output"}
          </Button>
        </div>
        {launchError && <p className="output-launch-error" role="alert">{launchError}</p>}
      </Card>
    </>
  );
}

/* ============================== Screen Test tab ============================== */

type TestMode = "rgb" | "bw" | "grid" | "aspect" | "boundary";

const testCards: { mode: TestMode; title: string; desc: string }[] = [
  { mode: "rgb", title: "RGB color test", desc: "Full-screen pure red, green and blue fields. Click to cycle." },
  { mode: "bw", title: "Black & white test", desc: "Alternating full black and white fields for contrast and backlight check." },
  { mode: "grid", title: "Grid & alignment", desc: "5% grid with center crosshair and alignment circles for projector setup." },
  { mode: "aspect", title: "Aspect ratio test", desc: "16:9 frame with corner markers to verify scaling and overscan." },
  { mode: "boundary", title: "Screen boundary", desc: "Edge-to-edge boundary frame and safe-area markers for masking." },
];

function TestOverlay({ mode, onExit }: { mode: TestMode; onExit: () => void }) {
  const [step, setStep] = useState(0);
  // Keep the latest callback in a ref so re-renders of the parent don't re-enter fullscreen.
  const exitRef = useRef(onExit);
  exitRef.current = onExit;

  useEffect(() => {
    document.documentElement.requestFullscreen?.().catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") exitRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  function onClick() {
    if (mode === "rgb") setStep((s) => (s + 1) % 3);
    else if (mode === "bw") setStep((s) => (s + 1) % 2);
  }

  let content: ReactNode;
  if (mode === "rgb") {
    content = <div className="test-fill" style={{ background: ["#ff0000", "#00ff00", "#0000ff"][step] }} />;
  } else if (mode === "bw") {
    content = <div className="test-fill" style={{ background: step === 0 ? "#000000" : "#ffffff" }} />;
  } else if (mode === "grid") {
    content = (
      <div className="test-grid">
        <div className="test-cross test-cross--v" />
        <div className="test-cross test-cross--h" />
        <div className="test-circle test-circle--outer" />
        <div className="test-circle test-circle--inner" />
      </div>
    );
  } else if (mode === "aspect") {
    content = (
      <div className="test-aspect">
        <span className="test-aspect__corner test-aspect__corner--tl">16:9</span>
        <span className="test-aspect__corner test-aspect__corner--br">overscan check</span>
      </div>
    );
  } else {
    content = (
      <div className="test-boundary">
        <div className="test-boundary__safe">
          <span>safe area</span>
        </div>
      </div>
    );
  }

  const interactive = mode === "rgb" || mode === "bw";

  return (
    <div
      className={`test-overlay test-overlay--${mode}`}
      onClick={interactive ? onClick : undefined}
      style={mode === "bw" ? { background: step === 0 ? "#000" : "#fff" } : undefined}
    >
      {content}
      <button
        className="test-overlay__exit"
        onClick={(e) => {
          e.stopPropagation();
          onExit();
        }}
      >
        <IconX size={12} />
        Esc · exit
      </button>
    </div>
  );
}

function ScreenTestTab() {
  const [test, setTest] = useState<TestMode | null>(null);

  return (
    <>
      <Card className="table-card">
        <div className="table-toolbar">
          <span className="table-toolbar__info">
            Safe visual tests for the target output. Click cycles colors; Esc or the exit button always
            returns.
          </span>
        </div>
        <div className="test-grid-cards">
          {testCards.map((t) => (
            <Card key={t.mode} className="test-card">
              <div className={`test-card__thumb test-card__thumb--${t.mode}`} />
              <span className="test-card__title">{t.title}</span>
              <p className="test-card__desc">{t.desc}</p>
              <button className="btn btn--secondary" onClick={() => setTest(t.mode)}>
                <IconCast size={14} />
                Launch test
              </button>
            </Card>
          ))}
        </div>
      </Card>

      {test && <TestOverlay mode={test} onExit={() => setTest(null)} />}
    </>
  );
}

/* ============================== Module root ============================== */

export function DisplayManager({
  displays,
  output,
  setOutput,
  onRefreshDisplays,
  onOpenAudience,
}: {
  displays: DisplayDevice[];
  output: OutputTargets;
  setOutput: Dispatch<SetStateAction<OutputTargets>>;
  onRefreshDisplays: () => Promise<DisplayDevice[]>;
  onOpenAudience: (display: DisplayDevice) => Promise<void>;
}) {
  const [tab, setTab] = useState<TabId>("displays");
  const [scanning, setScanning] = useState(true);
  const [lastDetected, setLastDetected] = useState("Detecting displays…");
  const [detectionError, setDetectionError] = useState<string | null>(null);

  async function refresh() {
    setScanning(true);
    setDetectionError(null);
    try {
      await onRefreshDisplays();
      setLastDetected(`Last detected ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`);
    } catch (error) {
      setDetectionError(error instanceof Error ? error.message : String(error));
      setLastDetected("Last scan failed");
    } finally {
      setScanning(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Operations"
        title="Display Manager"
        subtitle="Connected displays, output targets and screen tests"
      />

      <div className="tab-bar" role="tablist" aria-label="Display manager sections">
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

      {tab === "displays" && (
        <DisplaysTab
          displays={displays}
          scanning={scanning}
          lastDetected={lastDetected}
          detectionError={detectionError}
          onRefresh={() => void refresh()}
        />
      )}
      {tab === "output" && <OutputTab displays={displays} output={output} setOutput={setOutput} onOpenAudience={onOpenAudience} />}
      {tab === "test" && <ScreenTestTab />}
    </div>
  );
}
