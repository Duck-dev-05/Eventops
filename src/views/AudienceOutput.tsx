import { useEffect, useState } from "react";
import { AUDIENCE_EVENT, AUDIENCE_STATE_KEY, type AudienceState } from "../services/audience";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { loadMediaBlob } from "../services/mediaFiles";
import { IconActivity } from "../components/icons";

function readState(): AudienceState {
  try {
    const value = JSON.parse(localStorage.getItem(AUDIENCE_STATE_KEY) ?? "null") as AudienceState | null;
    if (value && typeof value.nonce === "string") return value;
  } catch {
    // Ignore malformed state and show the idle screen.
  }
  return { nonce: "initial", mediaId: null, name: "", kind: null };
}

export function AudienceOutput() {
  const [state, setState] = useState(readState);
  const [mediaUrl, setMediaUrl] = useState<{ nonce: string; url: string } | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if ("__TAURI_INTERNALS__" in window) void getCurrentWindow().close().catch(() => undefined);
      else window.close();
    };
    window.addEventListener("keydown", onKey);
    const update = () => setState(readState());
    window.addEventListener("storage", update);
    const timer = window.setInterval(update, 300);
    let unlisten: (() => void) | undefined;
    void listen<AudienceState>(AUDIENCE_EVENT, ({ payload }) => setState(payload)).then((stop) => {
      unlisten = stop;
    }).catch(() => undefined);
    return () => {
      window.removeEventListener("storage", update);
      window.removeEventListener("keydown", onKey);
      window.clearInterval(timer);
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    setMediaUrl(null);
    setMissing(false);
    if (!state.mediaId) return;

    loadMediaBlob(state.mediaId).then((blob) => {
      if (cancelled) return;
      if (!blob) {
        setMissing(true);
        return;
      }
      objectUrl = URL.createObjectURL(blob);
      setMediaUrl({ nonce: state.nonce, url: objectUrl });
    }).catch(() => {
      if (!cancelled) setMissing(true);
    });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [state.nonce, state.mediaId]);

  const url = mediaUrl?.nonce === state.nonce ? mediaUrl.url : null;
  const onError = () => setMissing(true);
  let content = <div className="audience-idle"><IconActivity size={34} /><strong>{state.name || "Audience output ready"}</strong><span>{missing ? "This media file is not available on this device." : "Stand by for the next cue."}</span></div>;

  if (url && state.kind === "video") content = <video key={state.nonce} className="audience-media" src={url} autoPlay playsInline onError={onError} />;
  else if (url && state.kind === "image") content = <img key={state.nonce} className="audience-media" src={url} alt={state.name} onError={onError} />;
  else if (url && state.kind === "audio") content = <audio key={state.nonce} className="audience-audio" src={url} autoPlay controls onError={onError} />;
  else if (url && state.kind === "document" && state.name.toLowerCase().endsWith(".pdf")) content = <iframe key={state.nonce} className="audience-pdf" src={url} title={state.name} />;
  else if (state.mediaId && !url && !missing) content = <div className="audience-idle"><strong>Loading cue</strong><span>{state.name}</span></div>;

  if (state.kind && !["video", "image", "audio"].includes(state.kind) && !(state.kind === "document" && state.name.toLowerCase().endsWith(".pdf"))) {
    content = <div className="audience-idle"><strong>{state.name}</strong><span>This file type cannot be shown on audience output.</span></div>;
  }

  return <main className="audience-screen">{content}</main>;
}
