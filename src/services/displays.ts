import { invoke } from "@tauri-apps/api/core";
import type { DisplayDevice } from "../data";

interface DetectedDisplay {
  id: string;
  order: number;
  name: string;
  shortName: string;
  deviceKey: string;
  connection: DisplayDevice["connection"];
  isPrimary: boolean;
  resolution: string;
  refresh: number;
  orientation: DisplayDevice["orientation"];
  scale: number;
  pos: DisplayDevice["pos"];
  supportedResolutions: string[];
  supportedRefreshRates: number[];
  adjustable: boolean;
  note: string;
}

export interface ScreenCapture {
  displayId: string;
  width: number;
  height: number;
  capturedAt: string;
  dataUrl: string;
}

export async function captureNativeDisplay(displayId: string): Promise<ScreenCapture> {
  if (!("__TAURI_INTERNALS__" in window)) {
    throw new Error("Screen capture is available in the installed Windows desktop app.");
  }
  return invoke<ScreenCapture>("capture_display", { displayId });
}

export async function detectNativeDisplays(): Promise<DisplayDevice[]> {
  if (!("__TAURI_INTERNALS__" in window)) {
    throw new Error("Windows API display detection is available in the installed desktop app.");
  }
  return invoke<DetectedDisplay[]>("detect_displays");
}
