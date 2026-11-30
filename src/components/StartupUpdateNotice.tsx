import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button, Modal } from "./ui";
import { APP_VERSION } from "../version";
import { fetchLatestRelease, isNewerVersion, type LatestRelease } from "../services/updates";

export function StartupUpdateNotice() {
  const [release, setRelease] = useState<LatestRelease | null>(null);
  const [openError, setOpenError] = useState("");

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void fetchLatestRelease().then((latest) => {
        if (active && latest && isNewerVersion(latest.version, APP_VERSION)) setRelease(latest);
      }).catch((error) => {
        console.warn("Could not check for EventOps updates", error);
      });
    }, 1200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  if (!release) return null;

  return (
    <Modal
      title="EventOps update available"
      subtitle={`${release.name} is ready to download.`}
      onClose={() => setRelease(null)}
    >
      <div className="modal__form">
        <p className="modal__hint-text">
          You have version {APP_VERSION}. EventOps {release.version} is available. Download the new installer from the official GitHub release page and install it to update.
        </p>
        {openError && <p className="modal__hint-text" role="alert" style={{ color: "var(--danger)" }}>{openError}</p>}
      </div>
      <footer className="modal__footer modal__footer--end">
        <div className="modal__footer-actions">
          <Button type="button" variant="ghost" onClick={() => setRelease(null)}>Later</Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => void openUrl(release.url).catch((error) => setOpenError(error instanceof Error ? error.message : String(error)))}
          >
            View release & download
          </Button>
        </div>
      </footer>
    </Modal>
  );
}
