import { useEffect, useMemo, useRef, useState } from "react";
import { Button, ConfirmDialog, EmptyState, Field, Modal, SearchInput, Select, TextInput } from "../components/ui";
import { IconDoc, IconPlus, IconX } from "../components/icons";
import { PowerPointPreview } from "../components/PowerPointPreview";
import { WordPreview } from "../components/WordPreview";
import { SpreadsheetPreview } from "../components/SpreadsheetPreview";
import { cloudConfigured } from "../services/supabase";
import { deleteEventFileBlob, downloadEventFileBlob, uploadEventFileBlob } from "../services/mediaFiles";
import { deleteCloudEventFile, loadCloudEventFiles, saveCloudEventFile, saveCloudEventFolder, subscribeCloudEventFiles, type CloudEventFileRecord, type CloudEventFolderRecord } from "../services/cloud-db";
import { loadLocalEventFilesForName } from "../services/db";

type StoredFile = { id: string; eventId: string; name: string; type: string; size: number; uploadedAt: string; uploader: string; folder: string; blob?: Blob };
type StoredFolder = { id: string; eventId: string; name: string };
const DB_NAME = "eventops-event-files";
const STORE = "files";
const FOLDERS = "folders";

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore(STORE, { keyPath: "id" });
      db.createObjectStore(FOLDERS, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open event file storage."));
  });
}

/** Largest single file accepted. Files are stored in the browser database on this device. */
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

function formatLimit(bytes: number) {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

async function readAll<T>(store: string): Promise<T[]> {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const request = db.transaction(store).objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error ?? new Error("Could not read event files."));
  });
}

async function writeRecord(store: string, value: StoredFile | StoredFolder): Promise<void> {
  const db = await openStore();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not save event file."));
  });
}

async function removeRecord(store: string, id: string): Promise<void> {
  const db = await openStore();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not remove event file."));
  });
}

function formatSize(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function fileKind(file: StoredFile) {
  if (file.type.startsWith("image/")) return "Image";
  if (file.type.startsWith("video/")) return "Video";
  if (file.type.startsWith("audio/")) return "Audio";
  const extension = file.name.split(".").pop()?.toUpperCase();
  return extension || "File";
}

export function EventFiles({ eventId, eventName, uploader, onActivity }: { eventId: string; eventName: string; uploader: string; onActivity: (action: string, target: string) => void }) {
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [folders, setFolders] = useState<StoredFolder[]>([]);
  const [folder, setFolder] = useState("all");
  const [query, setQuery] = useState("");
  const [folderModal, setFolderModal] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [preview, setPreview] = useState<(StoredFile & { blob: Blob }) | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [removing, setRemoving] = useState<StoredFile | null>(null);
  const [dragFileId, setDragFileId] = useState<string | null>(null);
  const [dropFolder, setDropFolder] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previewUrl = useMemo(() => preview ? URL.createObjectURL(preview.blob) : null, [preview]);

  async function refresh() {
    setBusy(true); setError(null);
    try {
      if (cloudConfigured) {
        const cloud = await loadCloudEventFiles(eventId);
        setFiles(cloud.files.map((file) => ({ id: file.id, eventId: file.event_id, name: file.name, type: file.type, size: file.size, uploadedAt: file.uploaded_at, uploader: file.uploader, folder: file.folder }))
          .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)));
        setFolders(cloud.folders.map((item) => ({ id: item.id, eventId: item.event_id, name: item.name })));
      } else {
        const [allFiles, allFolders] = await Promise.all([readAll<StoredFile>(STORE), readAll<StoredFolder>(FOLDERS)]);
        setFiles(allFiles.filter((file) => file.eventId === eventId).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)));
        setFolders(allFolders.filter((item) => item.eventId === eventId));
      }
    } catch (err) { setError(err instanceof Error ? err.message : "Event files are unavailable in this environment."); }
    finally { setBusy(false); }
  }
  useEffect(() => { void refresh(); }, [eventId]);
  useEffect(() => {
    if (!cloudConfigured) return;
    return subscribeCloudEventFiles(eventId, () => { void refresh(); }, (err) => setError(err instanceof Error ? err.message : "Event file sync disconnected."));
  }, [eventId]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  async function syncLocalFiles() {
    setError(null);
    try {
      const [local, localFiles, localFolders] = await Promise.all([
        eventName ? loadLocalEventFilesForName(eventName) : Promise.resolve({ files: [], folders: [] }),
        readAll<StoredFile>(STORE),
        readAll<StoredFolder>(FOLDERS),
      ]);
      const eventFiles = [...local.files, ...localFiles.filter((file) => file.eventId === eventId)];
      const eventFolders = [...local.folders, ...localFolders.filter((item) => item.eventId === eventId)];
      const existing = await loadCloudEventFiles(eventId);
      const fileIdentity = (name: string, targetFolder: string, size: number, uploadedAt: string) => `${name.toLowerCase()}|${targetFolder}|${size}|${uploadedAt}`;
      const filesByName = new Map<string, CloudEventFileRecord>();
      for (const row of existing.files) {
        const key = fileIdentity(row.name, row.folder, row.size, row.uploaded_at);
        if (!filesByName.has(key)) filesByName.set(key, row);
      }
      const foldersByName = new Map<string, CloudEventFolderRecord>();
      for (const row of existing.folders) if (!foldersByName.has(row.name.toLowerCase())) foldersByName.set(row.name.toLowerCase(), row);
      for (const item of eventFolders) {
        const key = item.name.toLowerCase();
        if (foldersByName.has(key)) continue;
        const record = { id: `folder-${crypto.randomUUID()}`, event_id: eventId, name: item.name };
        await saveCloudEventFolder(record);
        foldersByName.set(key, record);
      }
      for (const file of eventFiles) {
        if (!file.blob) continue;
        const targetFolder = file.folder ? foldersByName.get(eventFolders.find((item) => item.id === file.folder)?.name.toLowerCase() ?? "")?.id ?? "" : "";
        const key = fileIdentity(file.name, targetFolder, file.size, file.uploadedAt);
        if (filesByName.has(key)) continue;
        const targetId = `file-${crypto.randomUUID()}`;
        await uploadEventFileBlob(eventId, targetId, file.blob);
        try {
          const record: CloudEventFileRecord = { id: targetId, event_id: eventId, name: file.name, type: file.type, size: file.size, uploaded_at: file.uploadedAt, uploader: file.uploader, folder: targetFolder };
          await saveCloudEventFile(record);
          filesByName.set(key, record);
        } catch (err) {
          await deleteEventFileBlob(eventId, targetId).catch(() => undefined);
          throw err;
        }
      }
      await refresh();
      setError(eventFiles.length || eventFolders.length ? null : "No local event files or folders were found to sync.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not sync local event files."); }
  }

  async function upload(list: FileList | File[]) {
    setError(null);
    for (const file of Array.from(list)) {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      const allowed = ["pdf", "ppt", "pptx", "doc", "docx", "xls", "xlsx", "png", "jpg", "jpeg", "gif", "webp", "mp4", "mov", "mp3", "wav", "m4a"];
      if (!allowed.includes(ext)) { setError(`${file.name} is not a supported event document format.`); continue; }
      if (file.size > MAX_UPLOAD_BYTES) { setError(`${file.name} is ${formatSize(file.size)}. The limit is ${formatLimit(MAX_UPLOAD_BYTES)} per file.`); continue; }
      const id = `file-${crypto.randomUUID()}`;
      const record: StoredFile = { id, eventId, name: file.name, type: file.type || "application/octet-stream", size: file.size, uploadedAt: new Date().toISOString(), uploader, folder: folder === "all" || folder === "root" ? "" : folder, blob: file };
      try {
        if (cloudConfigured) {
          await uploadEventFileBlob(eventId, id, file);
          try {
            await saveCloudEventFile({ id, event_id: eventId, name: record.name, type: record.type, size: record.size, uploaded_at: record.uploadedAt, uploader, folder: record.folder });
          } catch (err) {
            await deleteEventFileBlob(eventId, id).catch(() => undefined);
            throw err;
          }
        } else await writeRecord(STORE, record);
        onActivity("uploaded file", file.name);
      } catch (err) { setError(err instanceof Error ? err.message : "Could not upload this file."); }
    }
    await refresh();
  }

  async function createFolder(e: React.FormEvent) {
    e.preventDefault();
    const name = folderName.trim();
    if (!name || folders.some((item) => item.name.toLowerCase() === name.toLowerCase())) return;
    try {
      const record = { id: `folder-${crypto.randomUUID()}`, eventId, name };
      if (cloudConfigured) await saveCloudEventFolder({ id: record.id, event_id: eventId, name });
      else await writeRecord(FOLDERS, record);
      onActivity("created folder", name);
      setFolderName(""); setFolderModal(false); await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not create folder."); }
  }

  async function removeFile(file: StoredFile) {
    let cloudCopy: Blob | null = null;
    try {
      if (cloudConfigured) {
        cloudCopy = file.blob ?? await downloadEventFileBlob(eventId, file.id);
        await deleteEventFileBlob(eventId, file.id);
        try {
          await deleteCloudEventFile(file.id);
        } catch (err) {
          await uploadEventFileBlob(eventId, file.id, cloudCopy).catch(() => undefined);
          throw err;
        }
      } else await removeRecord(STORE, file.id);
      if (cloudConfigured) await removeRecord(STORE, file.id).catch(() => undefined);
      onActivity("removed file", file.name);
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not remove file."); }
  }

  const deleteFile = (file: StoredFile) => setRemoving(file);

  // Move a file into a folder ("" means unfiled). Used by drag-and-drop onto a folder chip.
  async function moveFile(file: StoredFile, folderId: string) {
    if (file.folder === folderId) return;
    try {
      if (cloudConfigured) await saveCloudEventFile({ id: file.id, event_id: eventId, name: file.name, type: file.type, size: file.size, uploaded_at: file.uploadedAt, uploader: file.uploader, folder: folderId });
      else await writeRecord(STORE, { ...file, folder: folderId });
      onActivity("moved file", file.name);
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not move file."); }
  }

  const visible = files.filter((file) => (folder === "all" || file.folder === (folder === "root" ? "" : folder)) && (!query || file.name.toLowerCase().includes(query.toLowerCase())));
  const canPreview = (file: StoredFile) => file.type.startsWith("image/") || file.type.startsWith("video/") || file.type.startsWith("audio/") || file.type === "application/pdf" || /\.(pdf|pptx?|docx|docm|xlsx?|xlsm)$/i.test(file.name);
  async function getBlob(file: StoredFile): Promise<Blob> {
    if (file.blob) return file.blob;
    return downloadEventFileBlob(eventId, file.id);
  }

  async function openPreview(file: StoredFile) {
    try {
      const blob = await getBlob(file);
      setPreview({ ...file, blob });
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load file preview."); }
  }

  async function download(file: StoredFile) {
    try {
      const blob = await getBlob(file);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not download event file."); }
  }

  return (
    <section className="event-files" aria-label="Event files">
      <div className="event-files__toolbar"><div className="event-files__filters"><Select value={folder} onChange={setFolder} options={[{ value: "all", label: "All folders" }, { value: "root", label: "Unfiled" }, ...folders.map((item) => ({ value: item.id, label: item.name }))]} /><SearchInput value={query} onChange={setQuery} placeholder="Search event files…" /></div><div className="event-files__actions">{cloudConfigured && <Button variant="secondary" onClick={() => void syncLocalFiles()}>Sync local files</Button>}<Button variant="secondary" onClick={() => setFolderModal(true)}><IconPlus size={14} /> New folder</Button><Button variant="primary" onClick={() => inputRef.current?.click()}><IconPlus size={14} /> Upload files</Button><input ref={inputRef} type="file" multiple hidden accept=".pdf,.ppt,.pptx,.doc,.docx,.docm,.xls,.xlsx,.xlsm,image/*,video/*,audio/*" onChange={(e) => { if (e.target.files) void upload(e.target.files); e.currentTarget.value = ""; }} /></div></div>
      <div className={`event-files__drop ${dragging ? "event-files__drop--active" : ""}`} onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) void upload(e.dataTransfer.files); }}>
        <p>Drop event documents here, or <button onClick={() => inputRef.current?.click()}>browse files</button></p><span>PDF, Office documents, images, video and audio · Up to {formatLimit(MAX_UPLOAD_BYTES)} per file · {cloudConfigured ? "Stored in private event cloud storage" : "Stored locally on this device"}</span>
      </div>
      {error && <div className="event-files__error" role="alert">{error}</div>}
      {files.length > 0 && (<div className="event-files__targets" aria-label="Move files to folder">{[{ id: "", name: "Unfiled" }, ...folders].map((target) => <span key={target.id || "unfiled"} className={`event-files__target ${dropFolder === target.id ? "event-files__target--drop" : ""}`} onDragOver={(e) => { if (!dragFileId) return; e.preventDefault(); setDropFolder(target.id); }} onDragLeave={() => setDropFolder(null)} onDrop={(e) => { e.preventDefault(); const file = files.find((item) => item.id === dragFileId); if (file) void moveFile(file, target.id); setDragFileId(null); setDropFolder(null); }}>{target.name}</span>)}</div>)}
      {busy ? <div className="event-files__loading" role="status">Loading event files…</div> : visible.length === 0 ? <EmptyState icon={<IconDoc size={22} />} title={query ? "No files match your search" : "No event files yet"} hint={query ? "Try another file name or folder." : "Keep briefs, floor plans and working documents here. Playback assets stay in Media Center."} action={!query ? <Button variant="primary" onClick={() => inputRef.current?.click()}><IconPlus size={14} /> Upload a file</Button> : undefined} /> : (
                <div className="event-files__list" role="table" aria-label="Event files"><div className="event-files__row event-files__row--head" role="row"><span>File</span><span>Type</span><span>Size</span><span>Uploaded</span><span>By</span><span>Actions</span></div>{visible.map((file) => <div className="event-files__row" role="row" key={file.id} draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", file.id); setDragFileId(file.id); }} onDragEnd={() => { setDragFileId(null); setDropFolder(null); }}><span className="event-files__name"><IconDoc size={17} /><strong>{file.name}</strong></span><span>{fileKind(file)}</span><span>{formatSize(file.size)}</span><span>{new Date(file.uploadedAt).toLocaleDateString()}</span><span>{file.uploader}</span><span className="event-files__row-actions">{canPreview(file) && <button onClick={() => void openPreview(file)}>Preview</button>}<button onClick={() => void download(file)}>Download</button><button className="event-files__remove" aria-label={`Remove ${file.name}`} onClick={() => void deleteFile(file)}><IconX size={14} /></button></span></div>)}</div>
      )}
      {folderModal && <Modal title="Create folder" subtitle="Organize documents for this event." onClose={() => setFolderModal(false)}><form className="modal__form" onSubmit={createFolder}><Field label="Folder name"><TextInput autoFocus value={folderName} onChange={(e) => setFolderName(e.target.value)} placeholder="e.g. Venue plans" /></Field>{folders.some((item) => item.name.toLowerCase() === folderName.trim().toLowerCase()) && <p className="form-error">A folder with that name already exists.</p>}<footer className="modal__footer modal__footer--end"><div className="modal__footer-actions"><Button variant="ghost" type="button" onClick={() => setFolderModal(false)}>Cancel</Button><Button variant="primary" type="submit" disabled={!folderName.trim() || folders.some((item) => item.name.toLowerCase() === folderName.trim().toLowerCase())}>Create folder</Button></div></footer></form></Modal>}
      {removing && <ConfirmDialog title="Remove file?" message={`“${removing.name}” will be removed from this event. This cannot be undone.`} confirmLabel="Remove" onConfirm={() => { const file = removing; setRemoving(null); void removeFile(file); }} onCancel={() => setRemoving(null)} />}
      {preview && previewUrl && <Modal title={preview.name} subtitle={`${fileKind(preview)} · ${formatSize(preview.size)}`} onClose={() => setPreview(null)} wide><div className="event-files__preview">{/\.pptx?$/i.test(preview.name) ? <PowerPointPreview file={preview.blob} /> : /\.(docx|docm)$/i.test(preview.name) ? <WordPreview file={preview.blob} /> : /\.(xlsx?|xlsm)$/i.test(preview.name) ? <SpreadsheetPreview file={preview.blob} /> : preview.type.startsWith("image/") ? <img src={previewUrl} alt={preview.name} /> : preview.type.startsWith("video/") ? <video src={previewUrl} controls /> : preview.type.startsWith("audio/") ? <audio src={previewUrl} controls /> : <iframe src={previewUrl} title={preview.name} />}</div></Modal>}
    </section>
  );
}
