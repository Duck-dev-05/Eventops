import { useEffect, useMemo, useRef, useState, type ComponentType, type DragEvent, type FormEvent, type ReactNode } from "react";
import { deleteCloudMediaBlob, deleteLocalMediaBlob, deleteMediaBlob, listLocalMediaBlobIds, loadLocalMediaBlob, loadMediaBlob, MAX_MEDIA_BYTES, saveMediaBlob, uploadMediaBlob } from "../services/mediaFiles";
import { cloudConfigured } from "../services/supabase";
import { loadLocalMediaAssets, saveMediaRecord } from "../services/db";
import { type EventItem, type MediaAsset, type MediaKind, type MediaStatus } from "../data";
import { PowerPointPreview } from "../components/PowerPointPreview";
import { WordPreview } from "../components/WordPreview";
import { SpreadsheetPreview } from "../components/SpreadsheetPreview";
import { useData } from "../DataContext";
import { Button, Card, ChipGroup, ConfirmDialog, EmptyState, Field, Modal, PageHeader, SearchInput, Select, Tag, TextInput } from "../components/ui";
import { IconAudio, IconChevronRight, IconDoc, IconEdit, IconMedia, IconPlus, IconTrash, IconVideo, type IconProps } from "../components/icons";

type KindFilter = "all" | MediaKind;
type PickedMediaFile = { file: File; folderPath: string };
type MediaFolder = { id: string; label: string; event: EventItem | null; assets: MediaAsset[]; total: number };

const kindIcons: Record<MediaKind, ComponentType<IconProps>> = {
  video: IconVideo,
  image: IconMedia,
  audio: IconAudio,
  document: IconDoc,
};

const kindLabel: Record<MediaKind, string> = {
  video: "Video",
  image: "Image",
  audio: "Audio",
  document: "Document",
};

const statusLabel: Record<MediaStatus, string> = {
  ready: "Ready",
  processing: "Processing",
  missing: "Missing",
  unsupported: "Unsupported",
};

const statusBadge: Record<MediaStatus, string> = {
  ready: "badge--success",
  processing: "badge--upcoming",
  missing: "badge--warning",
  unsupported: "badge--danger",
};

const kindOptions = (Object.keys(kindLabel) as MediaKind[]).map((value) => ({ value, label: kindLabel[value] }));
const statusOptions = (Object.keys(statusLabel) as MediaStatus[]).map((value) => ({ value, label: statusLabel[value] }));

function AssetEditor({ asset, events, onSave, onReplace, onClose }: { asset: MediaAsset; events: string[]; onSave: (asset: MediaAsset) => Promise<boolean>; onReplace: (asset: MediaAsset, file: File) => Promise<boolean>; onClose: () => void }) {
  const [draft, setDraft] = useState<MediaAsset>(asset);
  const [replacement, setReplacement] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = draft.name.trim() !== "" && (!replacement || replacement.size <= MAX_MEDIA_BYTES);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    const next = {
      ...draft,
      name: draft.name.trim(),
      size: draft.size.trim(),
      updated: new Date().toLocaleDateString([], { day: "2-digit", month: "short" }),
    };
    const ok = replacement ? await onReplace(next, replacement) : await onSave(next);
    setSaving(false);
    if (!ok) setError("Could not save these changes. Check storage and try again.");
    if (ok) onClose();
  }

  return (
    <Modal title="Edit asset" subtitle="Update the library details or replace the local file." onClose={onClose}>
      <form className="modal__form" onSubmit={submit}>
        {error && <p className="form-error" role="alert">{error}</p>}
        <Field label="File name">
          <TextInput value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Opening_loop.mp4" autoFocus />
        </Field>
        <Field label="Type">
          <Select value={draft.kind} options={kindOptions} onChange={(v) => setDraft({ ...draft, kind: v as MediaKind })} />
        </Field>
        <Field label="Replace file">
          <input className="text-input" type="file" onChange={(e) => {
            const file = e.currentTarget.files?.[0] ?? null;
            setReplacement(file);
            if (file) setDraft((current) => ({ ...current, name: file.name, kind: kindFor(file), size: formatBytes(file.size) }));
          }} />
          <span className="media-editor__hint">Optional · syncs to cloud when configured · max {formatBytes(MAX_MEDIA_BYTES)}</span>
          {replacement && replacement.size > MAX_MEDIA_BYTES && <span className="form-error">This file is over the 100 MB limit.</span>}
        </Field>
        <Field label="Size">
          <TextInput value={draft.size} onChange={(e) => setDraft({ ...draft, size: e.target.value })} placeholder="e.g. 1.2 GB" />
        </Field>
        <Field label="Event folder">
          <Select value={draft.event} onChange={(v) => setDraft({ ...draft, event: v })} options={[{ value: "", label: "Unassigned" }, ...events.map((name) => ({ value: name, label: name }))]} />
        </Field>
        <Field label="Subfolder">
          <TextInput value={draft.folderPath ?? ""} onChange={(e) => setDraft({ ...draft, folderPath: normalizeFolderPath(e.target.value) })} placeholder="e.g. Slides/Final" />
        </Field>
        <Field label="Status">
          <Select value={draft.status} options={statusOptions} onChange={(v) => setDraft({ ...draft, status: v as MediaStatus })} />
        </Field>
        <footer className="modal__footer">
          <span />
          <div className="modal__footer-actions">
            <Button variant="ghost" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={!valid || saving}>
              {saving ? "Saving…" : replacement ? "Replace file & save" : "Save changes"}
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}

function AssetCard({ asset, onOpen, onEdit, onDelete }: { asset: MediaAsset; onOpen: () => void; onEdit: () => void; onDelete: () => void }) {
  const KindIcon = kindIcons[asset.kind];
  return (
    <Card className="media-card">
      <div className="media-thumb media-card__open" onClick={onOpen} title="Open"><KindIcon size={26} /></div>
      <div className="media-card__body media-card__open" onClick={onOpen} title="Open">
        <span className="media-card__name" title={asset.name}>{asset.name}</span>
        <div className="media-card__footer">
          <Tag tone="neutral">{kindLabel[asset.kind]}</Tag>
          <span className={`badge ${statusBadge[asset.status]}`}>{statusLabel[asset.status]}</span>
          <span className="media-card__size">{asset.size}</span>
        </div>
        <span className="media-card__meta">{asset.uploader} · {asset.updated}</span>
      </div>
      <div className="media-card__actions">
        <button className="btn btn--ghost" onClick={onEdit} aria-label={`Edit ${asset.name}`} title="Edit asset">
          <IconEdit size={14} />
        </button>
        <button className="btn btn--ghost media-card__delete" onClick={onDelete} aria-label={`Delete ${asset.name}`} title="Delete asset">
          <IconTrash size={14} />
        </button>
      </div>
    </Card>
  );
}

type UploadState = { total: number; done: number; current: string; failed: string[] };

// Status bar for files being added: progress while running, then the result.
function UploadBar({ upload, onDismiss }: { upload: UploadState; onDismiss: () => void }) {
  const running = upload.done < upload.total;
  const added = upload.done - upload.failed.length;
  const percent = upload.total ? Math.round((upload.done / upload.total) * 100) : 0;
  return (
    <div className="media-upload" role="status" aria-live="polite">
      <div className="media-upload__text">
        {running ? (
          <span>Uploading {upload.done + 1} of {upload.total}{upload.current ? ` · ${upload.current}` : ""}</span>
        ) : (
          <span>{added} of {upload.total} uploaded{upload.failed.length ? ` · ${upload.failed.length} not added` : ""}</span>
        )}
        {!running && upload.failed.length > 0 && <span className="media-upload__failed" title={upload.failed.join("\n")}>{upload.failed.join(", ")}</span>}
      </div>
      <div className="media-upload__track"><div className="media-upload__fill" style={{ width: `${percent}%` }} /></div>
      {!running && <button className="btn btn--ghost" type="button" onClick={onDismiss}>Dismiss</button>}
    </div>
  );
}

// Plays or shows a stored media file locally; source files stay on this device.
function MediaPreview({ asset, onClose }: { asset: MediaAsset; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [file, setFile] = useState<Blob | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    setUrl(null);
    setFile(null);
    setMissing(false);
    loadMediaBlob(asset.id)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          setMissing(true);
          return;
        }
        setFile(blob);
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setMissing(true);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [asset.id]);

  const isPresentation = /\.pptx?$/i.test(asset.name);
  const isWordDocument = /\.(docx|docm)$/i.test(asset.name);
  const isSpreadsheet = /\.(xlsx?|xlsm)$/i.test(asset.name);
  let body: ReactNode;
  if (missing) body = <div className="media-preview__empty">No file is stored for this item. Drop or choose the file again to view it.</div>;
  else if (!url || !file) body = <div className="media-preview__empty">Loading…</div>;
  else if (isPresentation) body = <PowerPointPreview file={file} />;
  else if (isWordDocument) body = <WordPreview file={file} />;
  else if (isSpreadsheet) body = <SpreadsheetPreview file={file} />;
  else if (asset.kind === "image") body = <img className="media-preview__image" src={url} alt={asset.name} />;
  else if (asset.kind === "video") body = <video className="media-preview__video" src={url} controls />;
  else if (asset.kind === "audio") body = <audio src={url} controls />;
  else if (asset.name.toLowerCase().endsWith(".pdf")) body = <iframe className="media-preview__frame" src={url} title={asset.name} />;
  else body = <div className="media-preview__empty">This file type cannot be previewed here. Use Save copy.</div>;

  return (
    <Modal title={asset.name} subtitle={`${kindLabel[asset.kind]} · ${asset.size} · ${asset.uploader} · ${asset.updated}`} onClose={onClose} wide>
      <div className="media-preview">
        {body}
        {url && (
          <div className="media-preview__actions">
            <a className="btn btn--secondary" href={url} download={asset.name}>Save copy</a>
          </div>
        )}
      </div>
    </Modal>
  );
}

function folderKey(label: string) {
  return label.trim().toLowerCase();
}

function FolderIcon({ size = 23 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 6.5h6l2 2H20a1.5 1.5 0 0 1 1.5 1.5v7.5a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-9a2 2 0 0 1 1-1.75z" />
      <path d="M2.7 11h18.6" />
    </svg>
  );
}

const videoExtensions = ["mp4", "mov", "mkv", "avi", "webm", "m4v"];
const imageExtensions = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "svg"];
const audioExtensions = ["mp3", "wav", "m4a", "aac", "flac", "ogg"];

function kindFor(file: File): MediaKind {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (file.type.startsWith("video/") || videoExtensions.includes(ext)) return "video";
  if (file.type.startsWith("image/") || imageExtensions.includes(ext)) return "image";
  if (file.type.startsWith("audio/") || audioExtensions.includes(ext)) return "audio";
  return "document";
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

function shortDate(time: number, withYear = false) {
  return new Date(time).toLocaleDateString([], withYear ? { day: "2-digit", month: "short", year: "numeric" } : { day: "2-digit", month: "short" });
}

const fileKey = (file: File) => `${file.name}|${file.size}|${file.lastModified}`;

function normalizeFolderPath(path: string) {
  return path.replace(/\\/g, "/").split("/").filter((part) => part && part !== "." && part !== "..").join("/");
}

// Picks real files or a whole folder from disk and lists name, type, size and date before registering them.
function RegisterAssets({ events, onImport, onClose }: { events: string[]; onImport: (files: PickedMediaFile[], eventName: string, status: MediaStatus) => void; onClose: () => void }) {
  const [files, setFiles] = useState<PickedMediaFile[]>([]);
  const [eventName, setEventName] = useState(events[0] ?? "");
  const [status, setStatus] = useState<MediaStatus>("ready");
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const totalBytes = files.reduce((sum, item) => sum + item.file.size, 0);

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    setFiles((current) => {
      const seen = new Set(current.map(({ file, folderPath }) => `${fileKey(file)}|${folderPath}`));
      const picked = Array.from(list).map((file) => {
        const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? "";
        const parts = relative.split("/").filter(Boolean);
        return { file, folderPath: normalizeFolderPath(parts.slice(0, -1).join("/")) };
      });
      return [...current, ...picked.filter(({ file, folderPath }) => !seen.has(`${fileKey(file)}|${folderPath}`))];
    });
  }

  function register() {
    if (!files.length) return;
    onImport(files, eventName, status);
    onClose();
  }

  return (
    <Modal title="Register media" subtitle="Files are copied into your local library and remain on this device." onClose={onClose} wide>
      <div className="media-register">
        <div className="media-register__pick">
          <Button variant="secondary" type="button" onClick={() => fileInput.current?.click()}>
            <IconPlus size={15} />
            Choose files
          </Button>
          <Button variant="secondary" type="button" onClick={() => folderInput.current?.click()}>
            <IconPlus size={15} />
            Choose folder
          </Button>
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
          <input ref={folderInput} type="file" multiple hidden {...({ webkitdirectory: "" } as Record<string, string>)} onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
          <span className="media-register__summary">{files.length ? `${files.length} ${files.length === 1 ? "file" : "files"} · ${formatBytes(totalBytes)}` : "No files chosen"}</span>
        </div>

        {files.length > 0 ? (
          <div className="media-register__list" role="table" aria-label="Files to register">
            <div className="media-register__row media-register__row--head" role="row">
              <span role="columnheader">File</span>
              <span role="columnheader">Type</span>
              <span role="columnheader">Size</span>
              <span role="columnheader">Modified</span>
              <span />
            </div>
            {files.map(({ file, folderPath }, index) => (
              <div className="media-register__row" role="row" key={`${fileKey(file)}|${folderPath}|${index}`}>
                <span className="media-register__name" title={folderPath ? `${folderPath}/${file.name}` : file.name} role="cell">{folderPath ? <><span className="media-register__path">{folderPath}/</span>{file.name}</> : file.name}</span>
                <span role="cell">{kindLabel[kindFor(file)]}</span>
                <span role="cell">{formatBytes(file.size)}</span>
                <span role="cell">{shortDate(file.lastModified, true)}</span>
                <button className="btn btn--ghost media-register__remove" type="button" onClick={() => setFiles(files.filter((_, i) => i !== index))} aria-label={`Remove ${file.name}`}>×</button>
              </div>
            ))}
          </div>
        ) : (
          <div className="media-register__empty">Choose files or a folder to list them here.</div>
        )}

        <div className="media-register__options">
          <Field label="Event folder">
            <Select value={eventName} onChange={setEventName} options={[{ value: "", label: "Unassigned" }, ...events.map((name) => ({ value: name, label: name }))]} />
          </Field>
          <Field label="Status">
            <Select value={status} options={statusOptions} onChange={(v) => setStatus(v as MediaStatus)} />
          </Field>
        </div>

        <div className="media-register__footer">
          <Button variant="ghost" type="button" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="button" onClick={register} disabled={!files.length}>
            {`Register ${files.length} ${files.length === 1 ? "file" : "files"}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function isFileDrag(e: { dataTransfer: DataTransfer }) {
  return Array.from(e.dataTransfer.types).includes("Files");
}

// Reads dropped files and expands dropped folders. Entries are captured synchronously, before the drop event ends.
async function filesFromDrop(data: DataTransfer): Promise<PickedMediaFile[]> {
  const roots = Array.from(data.items ?? [])
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => entry != null);
  if (roots.length === 0) return Array.from(data.files).map((file) => {
    const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? "";
    const parts = relative.split("/").filter(Boolean);
    return { file, folderPath: normalizeFolderPath(parts.slice(0, -1).join("/")) };
  });

  const files: PickedMediaFile[] = [];
  async function walk(entry: FileSystemEntry, parentPath: string): Promise<void> {
    const path = normalizeFolderPath(parentPath ? `${parentPath}/${entry.name}` : entry.isDirectory ? entry.name : "");
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      files.push({ file, folderPath: path.split("/").slice(0, -1).join("/") });
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    let batch: FileSystemEntry[];
    do {
      batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      for (const child of batch) await walk(child, path);
    } while (batch.length > 0);
  }
  for (const root of roots) await walk(root, "");
  return files;
}

export function MediaCenter({ uploader, onSave, onDelete }: { uploader: string; onSave: (asset: MediaAsset) => Promise<boolean>; onDelete: (id: string) => Promise<boolean> }) {
  const { mediaAssets, events, cues } = useData();
  const [editing, setEditing] = useState<MediaAsset | null>(null);
  const [deleting, setDeleting] = useState<MediaAsset | null>(null);
  const [previewing, setPreviewing] = useState<MediaAsset | null>(null);
  const [upload, setUpload] = useState<UploadState | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);
  const [kind, setKind] = useState<KindFilter>("all");
  const [query, setQuery] = useState("");
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);
  const [openSubfolderPath, setOpenSubfolderPath] = useState("");
  const normalizedQuery = query.trim().toLowerCase();

  const counts = useMemo(() => {
    const result: Record<KindFilter, number> = { all: mediaAssets.length, video: 0, image: 0, audio: 0, document: 0 };
    for (const asset of mediaAssets) result[asset.kind]++;
    return result;
  }, [mediaAssets]);

  const folders = useMemo(() => {
    const allFolders = new Map<string, MediaFolder>();
    const eventByName = new Map(events.map((event) => [folderKey(event.name), event]));
    for (const event of events) {
      const id = `event:${event.id}`;
      allFolders.set(id, { id, label: event.name, event, assets: [], total: 0 });
    }
    for (const asset of mediaAssets) {
      const label = asset.event.trim() || "Unassigned";
      const event = eventByName.get(folderKey(label)) ?? null;
      const id = event ? `event:${event.id}` : `legacy:${folderKey(label)}`;
      let folder = allFolders.get(id);
      if (!folder) {
        folder = { id, label, event, assets: [], total: 0 };
        allFolders.set(id, folder);
      }
      folder.total++;
      const matchesKind = kind === "all" || asset.kind === kind;
      const matchesQuery = !normalizedQuery || asset.name.toLowerCase().includes(normalizedQuery) || (asset.folderPath ?? "").toLowerCase().includes(normalizedQuery) || asset.uploader.toLowerCase().includes(normalizedQuery) || label.toLowerCase().includes(normalizedQuery);
      if (matchesKind && matchesQuery) folder.assets.push(asset);
    }
    const order = new Map(events.map((event, index) => [event.id, index]));
    return [...allFolders.values()].sort((a, b) => {
      if (a.event && b.event) return (order.get(a.event.id) ?? 0) - (order.get(b.event.id) ?? 0);
      if (a.event) return -1;
      if (b.event) return 1;
      return a.label.localeCompare(b.label);
    });
  }, [events, mediaAssets, kind, normalizedQuery]);

  const filteredFolders = folders.filter((folder) =>
    !normalizedQuery || folder.label.toLowerCase().includes(normalizedQuery) || folder.assets.length > 0,
  );
  const openFolder = folders.find((folder) => folder.id === openFolderId) ?? null;
  const assetsInFolder = openFolder?.assets ?? [];
  const folderPrefix = openSubfolderPath ? `${openSubfolderPath}/` : "";
  const assetsAtPath = assetsInFolder.filter((asset) => normalizeFolderPath(asset.folderPath ?? "") === openSubfolderPath);
  const subfoldersAtPath = [...new Set(assetsInFolder.flatMap((asset) => {
    const path = normalizeFolderPath(asset.folderPath ?? "");
    if (!path.startsWith(folderPrefix) || path === openSubfolderPath) return [];
    const child = path.slice(folderPrefix.length).split("/")[0];
    return child ? [child] : [];
  }))].sort((a, b) => a.localeCompare(b));
  const filteredAssetsCount = mediaAssets.filter((asset) => kind === "all" || asset.kind === kind).length;

  // Copies each file into local storage, then records it as an asset. The upload bar shows progress and the result.
  async function replaceFile(asset: MediaAsset, file: File): Promise<boolean> {
    if (file.size > MAX_MEDIA_BYTES) return false;
    const previous = await loadMediaBlob(asset.id);
    try {
      await saveMediaBlob(asset.id, file);
      await uploadMediaBlob(asset.id, file);
      const saved = await onSave({ ...asset, size: formatBytes(file.size), updated: shortDate(Date.now()) });
      if (!saved) {
        if (previous) {
          await saveMediaBlob(asset.id, previous);
          await uploadMediaBlob(asset.id, previous);
        } else {
          await deleteMediaBlob(asset.id).catch(() => undefined);
        }
      }
      return saved;
    } catch {
      if (previous) {
        await saveMediaBlob(asset.id, previous).catch(() => undefined);
        await uploadMediaBlob(asset.id, previous).catch(() => undefined);
      } else {
        await deleteMediaBlob(asset.id).catch(() => undefined);
      }
      return false;
    }
  }

  async function importFiles(picked: PickedMediaFile[], eventName: string, status: MediaStatus) {
    if (!picked.length) return;
    setUpload({ total: picked.length, done: 0, current: "", failed: [] });
    const failed: string[] = [];
    for (const [index, item] of picked.entries()) {
      const { file, folderPath } = item;
      setUpload((u) => (u ? { ...u, current: folderPath ? `${folderPath}/${file.name}` : file.name } : u));
      if (file.size > MAX_MEDIA_BYTES) {
        failed.push(`${file.name} (over 100 MB)`);
      } else {
        const id = `media-${crypto.randomUUID()}`;
        try {
          await saveMediaBlob(id, file);
          await uploadMediaBlob(id, file);
          const saved = await onSave({
            id,
            name: file.name,
            kind: kindFor(file),
            size: formatBytes(file.size),
            event: eventName,
            folderPath,
            uploader,
            updated: shortDate(file.lastModified),
            status,
          });
          if (!saved) {
            await deleteCloudMediaBlob(id).catch(() => undefined);
            await deleteLocalMediaBlob(id).catch(() => undefined);
            failed.push(file.name);
          }
        } catch {
          await deleteCloudMediaBlob(id).catch(() => undefined);
          await deleteLocalMediaBlob(id).catch(() => undefined);
          failed.push(file.name);
        }
      }
      setUpload((u) => (u ? { ...u, done: index + 1, failed: [...failed] } : u));
    }
  }

  // Dropped files go straight into the open event folder (or the first event), with no dialog.
  function acceptDrop(e: DragEvent<HTMLDivElement>) {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    const eventName = openFolder ? (openFolder.label === "Unassigned" ? "" : openFolder.label) : (events[0]?.name ?? "");
    setActionError(null);
    void filesFromDrop(e.dataTransfer)
      .then((dropped) => importFiles(dropped, eventName, "ready"))
      .catch((error: unknown) => setActionError(error instanceof Error ? error.message : "Could not read the dropped folder."));
  }

  function enterFolder(id: string) {
    setOpenFolderId(id);
    setOpenSubfolderPath("");
    setQuery("");
  }

  function enterSubfolder(name: string) {
    setOpenSubfolderPath((path) => normalizeFolderPath(path ? `${path}/${name}` : name));
  }

  async function syncExistingFiles() {
    try {
      const localAssets = await loadLocalMediaAssets();
      const localIds = new Set(await listLocalMediaBlobIds());
      const candidates = [...new Map([...localAssets, ...mediaAssets.filter((asset) => localIds.has(asset.id))].map((asset) => [asset.id, asset])).values()];
      if (!candidates.length) {
        setActionError("There are no locally stored media files to sync.");
        return;
      }
      setUpload({ total: candidates.length, done: 0, current: "", failed: [] });
      const failed: string[] = [];
      for (const [index, asset] of candidates.entries()) {
        setUpload((current) => current ? { ...current, current: asset.name } : current);
        try {
          if (!localIds.has(asset.id)) failed.push(`${asset.name} (no local copy)`);
          else {
            const blob = await loadLocalMediaBlob(asset.id);
            if (!blob) failed.push(`${asset.name} (no local copy)`);
            else {
              await uploadMediaBlob(asset.id, blob);
              if (!mediaAssets.some((cloudAsset) => cloudAsset.id === asset.id)) await saveMediaRecord(asset);
            }
          }
        } catch (error) {
          failed.push(`${asset.name} (${error instanceof Error ? error.message : "sync failed"})`);
        }
        setUpload((current) => current ? { ...current, done: index + 1, failed: [...failed] } : current);
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not list local media files.");
    }
  }

  return (
    <div className="page" onDragOver={(e) => { if (isFileDrag(e)) e.preventDefault(); }} onDrop={acceptDrop}>
      <PageHeader
        eyebrow="Production"
        title="Media Center"
        subtitle={`${mediaAssets.length} ${mediaAssets.length === 1 ? "asset" : "assets"} across ${events.length} event ${events.length === 1 ? "folder" : "folders"} · Event Files remain separate`}
        actions={
          <>
            {cloudConfigured && mediaAssets.length > 0 && <Button variant="secondary" onClick={() => void syncExistingFiles()} disabled={Boolean(upload && upload.done < upload.total)}>
              Sync local files
            </Button>}
            <Button variant="primary" onClick={() => setRegistering(true)}>
              <IconPlus size={15} />
              Register asset
            </Button>
          </>
        }
      />

      <Card className="table-card media-center-card">
        <div className="table-toolbar media-center-toolbar">
          {openFolder ? (
            <button className="media-folder-back" type="button" onClick={() => setOpenFolderId(null)}>
              <span aria-hidden="true">←</span> All event folders
            </button>
          ) : (
            <span className="media-folder-location">Event folders</span>
          )}
          <ChipGroup<KindFilter>
            value={kind}
            onChange={setKind}
            options={[
              { value: "all", label: "All", count: counts.all },
              { value: "video", label: "Video", count: counts.video },
              { value: "image", label: "Image", count: counts.image },
              { value: "audio", label: "Audio", count: counts.audio },
              { value: "document", label: "Document", count: counts.document },
            ]}
          />
          <SearchInput value={query} onChange={setQuery} placeholder={openFolder ? "Search this folder…" : "Search events or assets…"} className="table-toolbar__search" />
        </div>

        {openFolder ? (
          <section className="media-open-folder" aria-label={`${openFolder.label} media folder`}>
            <header className="media-open-folder__header">
              <div>
                <div className="media-open-folder__eyebrow">Event media folder</div>
                <h2>{openFolder.label}</h2>
                {openSubfolderPath && <nav className="media-subfolder-breadcrumb" aria-label="Current subfolder">
                  <button type="button" onClick={() => setOpenSubfolderPath("")}>{openFolder.label}</button>
                  {openSubfolderPath.split("/").map((part, index, parts) => <span key={`${part}-${index}`}>
                    <span aria-hidden="true">/</span>
                    {index === parts.length - 1 ? <strong>{part}</strong> : <button type="button" onClick={() => setOpenSubfolderPath(parts.slice(0, index + 1).join("/"))}>{part}</button>}
                  </span>)}
                </nav>}
                {openFolder.event && <span className={`badge badge--${openFolder.event.status}`}>{openFolder.event.status}</span>}
              </div>
              <span className="media-event-group__count">{assetsInFolder.filter((asset) => !openSubfolderPath || normalizeFolderPath(asset.folderPath ?? "") === openSubfolderPath || normalizeFolderPath(asset.folderPath ?? "").startsWith(`${openSubfolderPath}/`)).length} assets here</span>
            </header>
            {subfoldersAtPath.length > 0 && <div className="media-folder-grid media-subfolder-grid" aria-label="Subfolders">
              {subfoldersAtPath.map((name) => {
                const path = normalizeFolderPath(openSubfolderPath ? `${openSubfolderPath}/${name}` : name);
                const count = assetsInFolder.filter((asset) => {
                  const assetPath = normalizeFolderPath(asset.folderPath ?? "");
                  return assetPath === path || assetPath.startsWith(`${path}/`);
                }).length;
                return <button className="media-folder-tile" type="button" key={path} onClick={() => enterSubfolder(name)}>
                  <span className="media-folder-tile__icon"><FolderIcon size={24} /></span>
                  <span className="media-folder-tile__copy"><strong title={name}>{name}</strong><span>{count} {count === 1 ? "asset" : "assets"}</span></span>
                  <IconChevronRight size={17} className="media-folder-tile__arrow" />
                </button>;
              })}
            </div>}
            {assetsAtPath.length ? (
              <div className="media-grid">
                {assetsAtPath.map((asset) => <AssetCard key={asset.id} asset={asset} onOpen={() => setPreviewing(asset)} onEdit={() => setEditing(asset)} onDelete={() => setDeleting(asset)} />)}
              </div>
            ) : subfoldersAtPath.length === 0 ? (
              <div className="media-folder-empty">
                <div className="media-folder-empty__icon"><IconMedia size={22} /></div>
                <strong>{openFolder.total ? "No assets match these filters" : "This event folder is ready"}</strong>
                <p>{openFolder.total ? "Try another media type or search term." : "Media assets for this event will appear here. Event documents are available separately in the event’s Files tab."}</p>
              </div>
            ) : null}
          </section>
        ) : filteredFolders.length ? (
          <div className="media-folder-grid" aria-label="Event media folders">
            {filteredFolders.map((folder) => (
              <button className="media-folder-tile" type="button" key={folder.id} onClick={() => enterFolder(folder.id)}>
                <span className="media-folder-tile__icon"><FolderIcon size={24} /></span>
                <span className="media-folder-tile__copy">
                  <strong title={folder.label}>{folder.label}</strong>
                  <span>{folder.event?.status ? `${folder.event.status} · ` : ""}{folder.total} {folder.total === 1 ? "asset" : "assets"}</span>
                </span>
                <IconChevronRight size={17} className="media-folder-tile__arrow" />
              </button>
            ))}
            {normalizedQuery && filteredAssetsCount === 0 && (
              <p className="media-folder-grid__note">No media assets match the selected type and search. Matching event folders are still shown.</p>
            )}
          </div>
        ) : (
          <EmptyState
            icon={<IconMedia size={22} />}
            title={events.length ? "No event folders match your search" : "No event folders yet"}
            hint={events.length ? "Try a different event name or clear the search." : "Create an event first; its media folder will appear here automatically."}
          />
        )}
      </Card>

      {actionError && <div className="event-files__error" role="alert">{actionError}</div>}
      {upload && <UploadBar upload={upload} onDismiss={() => setUpload(null)} />}

      {previewing && <MediaPreview asset={previewing} onClose={() => setPreviewing(null)} />}

      {registering && <RegisterAssets events={events.map((event) => event.name)} onImport={importFiles} onClose={() => setRegistering(false)} />}

      {editing && (
        <AssetEditor
          asset={editing}
          events={events.map((event) => event.name)}
          onSave={onSave}
          onReplace={replaceFile}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete media asset?"
          message={`“${deleting.name}” and its locally and cloud-stored file will be deleted. Any Show Control cue linked to it will be unlinked${cues.some((cue) => cue.mediaAssetId === deleting.id && cue.status === "next") ? ", and the current audience output will switch to standby" : ""}.`}
          confirmLabel="Delete asset"
          onConfirm={() => {
            const asset = deleting;
            setDeleting(null);
            void (async () => {
              const removed = await onDelete(asset.id);
              if (!removed) return;
              if (previewing?.id === asset.id) setPreviewing(null);
              try {
                await deleteLocalMediaBlob(asset.id);
              } catch {
                setActionError(`The library record for “${asset.name}” was removed, but its local file could not be cleared.`);
              }
            })();
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
