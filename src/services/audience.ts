import { emit } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { availableMonitors } from "@tauri-apps/api/window";
import type { DisplayDevice, MediaKind } from "../data";

export const AUDIENCE_STATE_KEY = "eventops.audience";
export const AUDIENCE_EVENT = "eventops:audience-state";

export interface AudienceState {
  nonce: string;
  mediaId: string | null;
  name: string;
  kind: MediaKind | null;
}

export type AudiencePayload = Omit<AudienceState, "nonce">;

let browserOutput: Window | null = null;

export async function isAudienceWindowOpen(): Promise<boolean> {
  if ("__TAURI_INTERNALS__" in window) return (await WebviewWindow.getByLabel("audience")) !== null;
  return Boolean(browserOutput && !browserOutput.closed);
}

export async function publishAudienceState(state: AudiencePayload): Promise<void> {
  const payload: AudienceState = { ...state, nonce: crypto.randomUUID() };
  localStorage.setItem(AUDIENCE_STATE_KEY, JSON.stringify(payload));
  if ("__TAURI_INTERNALS__" in window) await emit(AUDIENCE_EVENT, payload);
}

function normalizeDeviceName(value: string | null | undefined) {
  const text = value ?? "";
  const prefix = "\\\\.\\";
  return (text.startsWith(prefix) ? text.slice(prefix.length) : text).trim().toLowerCase();
}

/** Opens a borderless fullscreen audience window on the selected native display. */
export async function openAudienceWindow(display: DisplayDevice): Promise<void> {
  if (!("__TAURI_INTERNALS__" in window)) {
    browserOutput = window.open(`${window.location.pathname}?audience=1`, "eventops-audience", "popup=yes");
    if (!browserOutput) throw new Error("The audience window was blocked. Allow pop-ups and try again.");
    return;
  }

  const monitors = await availableMonitors();
  const wanted = normalizeDeviceName(display.deviceKey);
  const monitor = monitors.find((item) => normalizeDeviceName(item.name) === wanted);
  if (!monitor) throw new Error(`Could not match ${display.name} to a Windows display. Refresh displays and try again.`);

  const position = monitor.position.toLogical(monitor.scaleFactor);
  const size = monitor.size.toLogical(monitor.scaleFactor);
  const existing = await WebviewWindow.getByLabel("audience");
  if (existing) await existing.close();

  await new Promise<void>((resolve, reject) => {
    const output = new WebviewWindow("audience", {
      url: `${window.location.pathname}?audience=1`,
      title: "EventOps Audience Output",
      x: position.x,
      y: position.y,
      width: size.width,
      height: size.height,
      minWidth: 320,
      minHeight: 240,
      decorations: false,
      fullscreen: true,
      focus: false,
      visible: true,
      resizable: false,
      skipTaskbar: true,
      backgroundColor: "#000000",
    });
    output.once("tauri://created", () => resolve());
    output.once<string>("tauri://error", (event) => reject(new Error(event.payload || "Could not open the audience output.")));
  });
}
