import { useEffect, useState } from "react";
import { Button, Card, CardHeader, Modal, PageHeader } from "../components/ui";
import { IconRefresh } from "../components/icons";
import { openUrl } from "@tauri-apps/plugin-opener";
import { APP_VERSION } from "../version";
import { fetchLatestRelease, GITHUB_RELEASES_URL, isNewerVersion, type LatestRelease } from "../services/updates";
import { downloadBackupPlan, inspectWorkspaceBackup, prepareWorkspaceBackup, restoreWorkspaceBackup } from "../services/backup";
import { cloudConfigured } from "../services/supabase";
import { THEMES, applyTheme, getTheme, type ThemeId } from "../theme";
import { createCloudBackup, downloadCloudBackupZip, listCloudBackups, prepareCloudRestore, restoreCloudBackupAsCopies, type CloudBackupSummary, type PreparedCloudRestore } from "../services/cloud-backup";
import type { DataStatus } from "./dashboard/model";

const THEME_META: Record<ThemeId, { bg: string; surface: string; desc: string }> = {
  graphite: { bg: "#0c1018", surface: "#121722", desc: "Neutral studio slate" },
  midnight: { bg: "#0c0a15", surface: "#131121", desc: "Deep violet control room" },
  aurora: { bg: "#071418", surface: "#0c1d22", desc: "Cool teal stage light" },
  ember: { bg: "#150e0a", surface: "#1e140f", desc: "Warm tungsten amber" },
};

const STATUS_BADGE: Record<DataStatus, { cls: string; label: string }> = {
  loading: { cls: "badge--upcoming", label: "Connecting" },
  ready: { cls: "badge--success", label: "Connected" },
  preview: { cls: "badge--draft", label: "Preview" },
  error: { cls: "badge--danger", label: "Error" },
};

export function Settings({
  dataStatus,
  dataError,
  onSyncDatabase,
}: {
  dataStatus?: DataStatus;
  dataError?: string | null;
  onSyncDatabase?: () => void;
}) {
  const [theme, setTheme] = useState<ThemeId>(getTheme);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateMessage, setUpdateMessage] = useState("");
  const [updateError, setUpdateError] = useState("");
  const [latestRelease, setLatestRelease] = useState<LatestRelease | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState("");
  const [backupError, setBackupError] = useState("");
  const [preparedRestore, setPreparedRestore] = useState<Awaited<ReturnType<typeof inspectWorkspaceBackup>> | null>(null);
  const [restoreConfirmation, setRestoreConfirmation] = useState(false);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [cloudBackups, setCloudBackups] = useState<CloudBackupSummary[]>([]);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudProgress, setCloudProgress] = useState("");
  const [cloudError, setCloudError] = useState("");
  const [cloudMessage, setCloudMessage] = useState("");
  const [preparedCloud, setPreparedCloud] = useState<PreparedCloudRestore | null>(null);
  const [cloudRestoreConfirmation, setCloudRestoreConfirmation] = useState(false);
  const inTauri = "__TAURI_INTERNALS__" in window;
  const dbMode = cloudConfigured ? "Supabase Cloud" : inTauri ? "Local SQLite" : "Browser Preview";
  const supabaseHost = (() => {
    const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    if (!url) return null;
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  })();

  const chooseTheme = (id: ThemeId) => {
    applyTheme(id);
    setTheme(id);
  };

  const badge = dataStatus ? STATUS_BADGE[dataStatus] : null;

  const checkForUpdates = async () => {
    setUpdateBusy(true);
    setUpdateError("");
    setUpdateMessage("");
    setLatestRelease(null);
    setUpdateAvailable(false);
    try {
      const release = await fetchLatestRelease();
      if (!release) {
        setUpdateMessage("No GitHub releases have been published yet. Check again later.");
      } else if (isNewerVersion(release.version, APP_VERSION)) {
        setLatestRelease(release);
        setUpdateAvailable(true);
        setUpdateMessage(`EventOps ${release.version} is available.`);
      } else {
        setUpdateMessage(`You’re up to date. Installed version: ${APP_VERSION}.`);
      }
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : String(error));
    } finally {
      setUpdateBusy(false);
    }
  };

  const openReleasePage = () => {
    const url = latestRelease?.url ?? GITHUB_RELEASES_URL;
    if (inTauri) {
      void openUrl(url).catch((error) => setUpdateError(error instanceof Error ? error.message : String(error)));
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  useEffect(() => {
    if (!cloudConfigured) return;
    let active = true;
    setCloudBusy(true);
    listCloudBackups().then((backups) => {
      if (active) setCloudBackups(backups);
    }).catch((error) => {
      if (active) setCloudError(error instanceof Error ? error.message : String(error));
    }).finally(() => {
      if (active) setCloudBusy(false);
    });
    return () => { active = false; };
  }, []);

  const makeCloudBackup = async () => {
    setCloudBusy(true);
    setCloudError("");
    setCloudMessage("");
    try {
      const backup = await createCloudBackup(setCloudProgress);
      setCloudBackups((current) => [backup, ...current.filter((item) => item.id !== backup.id)]);
      setCloudMessage("Cloud backup verified and stored in your private Supabase Storage. Download a ZIP copy for offline safekeeping.");
    } catch (error) {
      setCloudError(error instanceof Error ? error.message : String(error));
    } finally {
      setCloudBusy(false);
      setCloudProgress("");
    }
  };

  const refreshCloudBackups = async () => {
    setCloudBusy(true);
    setCloudError("");
    try { setCloudBackups(await listCloudBackups()); }
    catch (error) { setCloudError(error instanceof Error ? error.message : String(error)); }
    finally { setCloudBusy(false); }
  };

  const inspectCloudBackup = async (backup: CloudBackupSummary) => {
    setCloudBusy(true);
    setCloudError("");
    setCloudMessage("");
    setPreparedCloud(null);
    try { setPreparedCloud(await prepareCloudRestore(backup.id, setCloudProgress)); }
    catch (error) { setCloudError(error instanceof Error ? error.message : String(error)); }
    finally { setCloudBusy(false); setCloudProgress(""); }
  };

  const restoreCloudAsCopies = async () => {
    if (!preparedCloud) return;
    setCloudBusy(true);
    setCloudError("");
    setCloudMessage("");
    setCloudRestoreConfirmation(false);
    try {
      const count = await restoreCloudBackupAsCopies(preparedCloud, setCloudProgress);
      setCloudMessage(`Restored ${count} event${count === 1 ? "" : "s"} as new drafts. Existing cloud records were not overwritten; refreshing the workspace now.`);
      setPreparedCloud(null);
      onSyncDatabase?.();
      await refreshCloudBackups();
    } catch (error) {
      setCloudError(error instanceof Error ? error.message : String(error));
    } finally {
      setCloudBusy(false);
      setCloudProgress("");
    }
  };

  const makeBackup = async () => {
    setBackupBusy(true);
    setBackupError("");
    setBackupMessage("");
    try {
      const plan = await prepareWorkspaceBackup();
      downloadBackupPlan(plan);
      setBackupMessage("Workspace backup is ready. Keep the downloaded ZIP somewhere separate from this PC.");
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : String(error));
    } finally {
      setBackupBusy(false);
    }
  };

  const inspectBackupFile = async (file?: File) => {
    setBackupError("");
    setBackupMessage("");
    setPreparedRestore(null);
    setRecoveryReady(false);
    if (!file) return;
    setBackupBusy(true);
    try {
      setPreparedRestore(await inspectWorkspaceBackup(file));
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : String(error));
    } finally {
      setBackupBusy(false);
    }
  };

  const createRecoveryCopy = async () => {
    setBackupBusy(true);
    setBackupError("");
    try {
      const recoveryCopy = await prepareWorkspaceBackup();
      downloadBackupPlan(recoveryCopy, "eventops-pre-restore-recovery");
      setRecoveryReady(true);
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : String(error));
    } finally {
      setBackupBusy(false);
    }
  };

  const restoreBackup = async () => {
    if (!preparedRestore || !recoveryReady) return;
    setBackupBusy(true);
    setBackupError("");
    setBackupMessage("");
    setRestoreConfirmation(false);
    try {
      await restoreWorkspaceBackup(preparedRestore);
      setPreparedRestore(null);
      setBackupMessage("Workspace restored. Reloading EventOps to load the restored data.");
      window.setTimeout(() => window.location.reload(), 1200);
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : String(error));
    } finally {
      setBackupBusy(false);
    }
  };

  const formatBytes = (bytes: number) => bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  return (
    <div className="page page--narrow">
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        subtitle="Appearance, cloud database status, keyboard navigation and studio workspace details"
      />

      <Card>
        <CardHeader title="Appearance" subtitle="Choose a color theme for your studio deck" />
        <div className="theme-picker">
          {THEMES.map((t) => {
            const meta = THEME_META[t.id];
            const active = theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                className={`theme-swatch ${active ? "theme-swatch--active" : ""}`}
                aria-pressed={active}
                onClick={() => chooseTheme(t.id)}
              >
                <span className="theme-swatch__preview" style={{ background: meta.bg }}>
                  <span className="theme-swatch__bar" style={{ background: meta.surface }}>
                    <span className="theme-swatch__dot" style={{ background: t.swatch }} />
                  </span>
                  <span className="theme-swatch__cards">
                    <span style={{ background: meta.surface, borderColor: `${t.swatch}55` }} />
                    <span style={{ background: meta.surface }} />
                  </span>
                </span>
                <span className="theme-swatch__name">{t.name}</span>
                <span className="theme-swatch__desc">{meta.desc}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {cloudConfigured && <Card>
        <CardHeader title="Supabase cloud backup & restore" subtitle="Create, download and restore verified ZIP snapshots in your private Supabase Storage" action={<Button type="button" variant="secondary" disabled={cloudBusy} onClick={() => void refreshCloudBackups()}><IconRefresh size={13} /> Refresh</Button>} />
        <div className="settings-list">
          <div className="setting-row">
            <div>
              <span className="setting-row__title">Create a cloud workspace backup</span>
              <span className="setting-row__desc">Exports cloud records visible to your signed-in account, plus accessible Media Center and Event Files binaries, into a checksummed ZIP stored under your private user folder in Supabase Storage. Pause edits/uploads during backup so its multi-request snapshot stays coherent. Maximum expanded size: 512 MB.</span>
            </div>
            <Button type="button" variant="primary" disabled={cloudBusy} onClick={() => void makeCloudBackup()}>{cloudBusy ? "Working…" : "Back up to Supabase"}</Button>
          </div>
          {cloudBusy && <p className="modal__hint-text" role="status">{cloudProgress || "Accessing private cloud backups…"}</p>}
          {cloudMessage && <p className="modal__hint-text" role="status">{cloudMessage}</p>}
          {cloudError && <p className="modal__hint-text" role="alert" style={{ color: "var(--danger)" }}>{cloudError}</p>}
          {!cloudBusy && cloudBackups.length === 0 && <p className="modal__hint-text">No valid cloud backups found in your private Storage folder.</p>}
          {cloudBackups.map((backup) => <div className="setting-row" key={backup.id}>
            <div>
              <span className="setting-row__title">Cloud backup · {new Date(backup.createdAt).toLocaleString()}</span>
              <span className="setting-row__desc">{backup.eventCount} events · {backup.records} records · {backup.mediaFiles} Media Center files · {backup.eventFiles} Event Files · {formatBytes(backup.totalBytes)} ZIP · app {backup.appVersion}</span>
            </div>
            <div className="page__actions">
              <Button type="button" variant="secondary" disabled={cloudBusy} onClick={() => { setCloudBusy(true); setCloudError(""); void downloadCloudBackupZip(backup.id, setCloudProgress).catch((error) => setCloudError(error instanceof Error ? error.message : String(error))).finally(() => { setCloudBusy(false); setCloudProgress(""); }); }}>Download ZIP</Button>
              <Button type="button" variant="secondary" disabled={cloudBusy} onClick={() => void inspectCloudBackup(backup)}>Verify & restore</Button>
            </div>
          </div>)}
          {preparedCloud && <div className="setting-row">
            <div>
              <span className="setting-row__title">Backup verified · {new Date(preparedCloud.summary.createdAt).toLocaleString()}</span>
              <span className="setting-row__desc">{preparedCloud.summary.eventCount} events · {preparedCloud.summary.records} records · {preparedCloud.summary.mediaFiles} Media Center files · {preparedCloud.summary.eventFiles} Event Files. Restore creates copies as new draft events; it never overwrites existing cloud rows.</span>
            </div>
            <Button type="button" variant="primary" disabled={cloudBusy} onClick={() => setCloudRestoreConfirmation(true)}>Restore as new copies</Button>
          </div>}
          <p className="modal__hint-text">Backups are stored in the existing private <code>eventops-media</code> bucket under your user ID. They are not encrypted by EventOps; use Supabase Storage encryption and access controls, and keep a separate offline ZIP copy for disaster recovery. Only records/files visible to your current account are included. Auth users, event memberships and invitations are intentionally excluded; restored events become new drafts owned by you.</p>
        </div>
      </Card>}

      {!cloudConfigured && <Card>
        <CardHeader title="Local backup & restore" subtitle="Protect the complete workspace, including SQLite data and locally stored file binaries" />
        <div className="settings-list">
          <div className="setting-row">
            <div>
              <span className="setting-row__title">Create a workspace backup</span>
              <span className="setting-row__desc">Downloads a versioned, checksummed ZIP containing events, tasks, schedules, cues, Media Center files, Event Files and folders. The archive may contain sensitive documents; store it securely. Maximum backup size: 512 MB.</span>
            </div>
            <Button type="button" variant="primary" disabled={backupBusy || cloudConfigured || !inTauri} onClick={makeBackup}>
              {backupBusy ? "Working…" : "Create backup"}
            </Button>
          </div>
          <div className="setting-row">
            <div>
              <span className="setting-row__title">Restore from a backup</span>
              <span className="setting-row__desc">Choose an EventOps ZIP to verify it and preview its contents before replacement. A separate recovery backup is downloaded before restoring.</span>
            </div>
            <label className="btn btn--secondary" style={{ opacity: backupBusy || cloudConfigured || !inTauri ? 0.5 : 1, pointerEvents: backupBusy || cloudConfigured || !inTauri ? "none" : "auto" }}>
              {backupBusy ? "Checking…" : "Choose backup"}
              <input type="file" accept=".zip,application/zip" disabled={backupBusy || cloudConfigured || !inTauri} hidden onChange={(event) => { void inspectBackupFile(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
            </label>
          </div>
          {(cloudConfigured || !inTauri) && <p className="modal__hint-text">{cloudConfigured ? "Local restore is disabled while Supabase Cloud is configured. Cloud backups and recovery are not included in this tool." : "Install the desktop app to back up or restore local workspace data."}</p>}
          {backupBusy && <p className="modal__hint-text">Processing the database and local files. Large workspaces may take a while.</p>}
          {backupMessage && <p className="modal__hint-text" role="status">{backupMessage}</p>}
          {backupError && <p className="modal__hint-text" role="alert" style={{ color: "var(--danger)" }}>{backupError}</p>}
          {preparedRestore && <div className="setting-row">
            <div>
              <span className="setting-row__title">Backup verified · {new Date(preparedRestore.summary.createdAt).toLocaleString()}</span>
              <span className="setting-row__desc">Database {formatBytes(preparedRestore.summary.databaseBytes)} · {preparedRestore.summary.records} records · {preparedRestore.summary.mediaFiles} Media Center files · {preparedRestore.summary.eventFiles} Event Files · {preparedRestore.summary.folders} folders</span>
              {preparedRestore.summary.records === 0 && preparedRestore.summary.mediaFiles === 0 && preparedRestore.summary.eventFiles === 0 && <span className="setting-row__desc" style={{ color: "var(--warning)" }}>This backup is empty. Restoring it will replace the current workspace with an empty one.</span>}
            </div>
            <Button type="button" variant="danger" disabled={backupBusy} onClick={() => { setRecoveryReady(false); setRestoreConfirmation(true); }}>Restore this backup</Button>
          </div>}
        </div>
      </Card>}

      {cloudRestoreConfirmation && preparedCloud && <Modal title="Restore cloud backup as copies?" subtitle="Existing Supabase records will not be overwritten." onClose={() => setCloudRestoreConfirmation(false)}>
        <div className="modal__form">
          <p className="modal__hint-text">This creates new draft copies of {preparedCloud.summary.eventCount} event(s), their schedules, team assignments, tasks, activity, and linked files. IDs are regenerated; memberships and invitations are not copied. Cue state is reset to queued, zone counts to zero/closed, active incidents to resolved, and display connections to disconnected. Restore uses multiple Supabase requests rather than one database transaction, so on failure it attempts to remove only the newly created copies and reports cleanup errors.</p>
          {cloudError && <p className="modal__hint-text" role="alert" style={{ color: "var(--danger)" }}>{cloudError}</p>}
        </div>
        <footer className="modal__footer modal__footer--end"><div className="modal__footer-actions">
          <Button type="button" variant="ghost" disabled={cloudBusy} onClick={() => setCloudRestoreConfirmation(false)}>Cancel</Button>
          <Button type="button" variant="primary" disabled={cloudBusy} onClick={() => void restoreCloudAsCopies()}>{cloudBusy ? "Restoring…" : "Create draft copies"}</Button>
        </div></footer>
      </Modal>}

      {restoreConfirmation && preparedRestore && <Modal title="Replace this workspace?" subtitle="This cannot be undone from inside EventOps." onClose={() => setRestoreConfirmation(false)}>
        <div className="modal__form">
          <p className="modal__hint-text">Restoring replaces all current local workspace data and local file binaries. First download a separate recovery ZIP of the current workspace and save it somewhere safe. EventOps will reload after a successful restore.</p>
          {recoveryReady && <p className="modal__hint-text" role="status">Recovery ZIP generated and download started. Confirm only after you have saved it somewhere safe.</p>}
          {backupError && <p className="modal__hint-text" role="alert" style={{ color: "var(--danger)" }}>{backupError}</p>}
        </div>
        <footer className="modal__footer modal__footer--end"><div className="modal__footer-actions">
          <Button type="button" variant="ghost" disabled={backupBusy} onClick={() => setRestoreConfirmation(false)}>Cancel</Button>
          {!recoveryReady
            ? <Button type="button" variant="secondary" disabled={backupBusy} onClick={() => void createRecoveryCopy()}>{backupBusy ? "Preparing…" : "Download recovery copy"}</Button>
            : <Button type="button" variant="danger" disabled={backupBusy} onClick={() => void restoreBackup()}>{backupBusy ? "Restoring…" : "I saved it — restore"}</Button>}
        </div></footer>
      </Modal>}

      <Card>
        <CardHeader
          title="Database & Runtime"
          subtitle="Storage backend active in this build"
          action={
            onSyncDatabase && (
              <Button variant="secondary" size="sm" onClick={onSyncDatabase}>
                <IconRefresh size={13} />
                Sync now
              </Button>
            )
          }
        />
        <div className="settings-list">
          <div className="setting-row">
            <div>
              <span className="setting-row__title">Database backend</span>
              <span className="setting-row__desc">
                {cloudConfigured
                  ? `Connected to ${supabaseHost ?? "Supabase"} with Realtime sync enabled.`
                  : "Configured via VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local."}
              </span>
            </div>
            <span className="setting-row__value">
              {badge && <span className={`badge ${badge.cls}`}>{badge.label}</span>}
              <span>{dbMode}</span>
            </span>
          </div>
          <div className="setting-row">
            <div>
              <span className="setting-row__title">Execution environment</span>
              <span className="setting-row__desc">Native Windows APIs (display detection, screen capture) are active in Tauri.</span>
            </div>
            <span className="setting-row__value">{inTauri ? "Tauri Desktop" : "Web Browser"}</span>
          </div>
          {dataError && (
            <div className="setting-row">
              <div>
                <span className="setting-row__title" style={{ color: "var(--danger)" }}>Last sync error</span>
                <span className="setting-row__desc">{dataError}</span>
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="Keyboard" subtitle="Move through EventOps without reaching for the mouse" />
        <div className="settings-list">
          <div className="setting-row">
            <div>
              <span className="setting-row__title">Command palette</span>
              <span className="setting-row__desc">Search events, tasks, cues and pages, then jump straight to them.</span>
            </div>
            <span className="setting-row__value"><kbd>Ctrl</kbd> <kbd>K</kbd></span>
          </div>
          <div className="setting-row">
            <div>
              <span className="setting-row__title">Fire next cue (Show Control)</span>
              <span className="setting-row__desc">Advance the active standby cue when Show Control is focused.</span>
            </div>
            <span className="setting-row__value"><kbd>Space</kbd></span>
          </div>
          <div className="setting-row">
            <div>
              <span className="setting-row__title">Close an overlay</span>
              <span className="setting-row__desc">Dismiss the command palette, screen test, or a dialog.</span>
            </div>
            <span className="setting-row__value"><kbd>Esc</kbd></span>
          </div>
          <div className="setting-row">
            <div>
              <span className="setting-row__title">Move the selection</span>
              <span className="setting-row__desc">Step through palette results before opening one.</span>
            </div>
            <span className="setting-row__value"><kbd>↑</kbd> <kbd>↓</kbd> <kbd>↵</kbd></span>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="App updates" subtitle="Check GitHub for a newer EventOps release" />
        <div className="settings-list">
          <div className="setting-row">
            <div>
              <span className="setting-row__title">Installed version · {APP_VERSION}</span>
              <span className="setting-row__desc">Update checks only notify you. Downloads and installation are always manual.</span>
            </div>
            <div className="page__actions">
              <Button type="button" variant="secondary" disabled={updateBusy} onClick={() => void checkForUpdates()}>
                {updateBusy ? "Checking…" : "Check for updates"}
              </Button>
              {updateAvailable && <Button type="button" variant="primary" onClick={openReleasePage}>Open release page</Button>}
            </div>
          </div>
          {updateMessage && <p className="modal__hint-text" role="status">{updateMessage}</p>}
          {updateError && <p className="modal__hint-text" role="alert" style={{ color: "var(--danger)" }}>{updateError}</p>}
        </div>
      </Card>

      <Card>
        <CardHeader title="Workspace" subtitle="EventOps · com.mductran.eventops" />
        <div className="settings-list">
          <div className="setting-row">
            <div>
              <span className="setting-row__title">Workspace name</span>
              <span className="setting-row__desc">Visible to everyone on the team.</span>
            </div>
            <span className="setting-row__value">EventOps HQ</span>
          </div>
          <div className="setting-row">
            <div>
              <span className="setting-row__title">Version</span>
              <span className="setting-row__desc">Installed desktop build.</span>
            </div>
            <span className="setting-row__value">{APP_VERSION}</span>
          </div>
        </div>
      </Card>
    </div>
  );
}
