import { invoke } from "@tauri-apps/api/core";
import { Zip, ZipPassThrough } from "fflate";
import { cloudConfigured } from "./supabase";
import { extractBackupArchive, safeBackupPath, sha256, verifyBackupEntries, type BackupEntry } from "./backup-validation";

type MediaRow = { id: string; blob: Blob };
type EventFileRow = { id: string; eventId: string; name: string; type: string; size: number; uploadedAt: string; uploader: string; folder: string; blob: Blob };
type EventFolderRow = { id: string; eventId: string; name: string };
type WorkspaceBackupPlan = { fileName: string; archive: Blob };
type LocalDatabaseSnapshot = { sqliteBase64: string; schemaVersion: number; recordCounts: Record<string, number> };
type Manifest = {
  format: "eventops-workspace-backup";
  formatVersion: 1;
  createdAt: string;
  appVersion: string;
  schemaVersion: number;
  recordCounts: Record<string, number>;
  database: { path: string; size: number; sha256: string };
  media: Array<{ id: string; path: string; mimeType: string; size: number }>;
  eventFiles: Array<{ id: string; eventId: string; name: string; type: string; size: number; uploadedAt: string; uploader: string; folder: string; path: string }>;
  eventFolders: EventFolderRow[];
  entries: BackupEntry[];
};

type PreparedRestore = {
  sqliteBase64: string;
  schemaVersion: number;
  media: MediaRow[];
  eventFiles: EventFileRow[];
  eventFolders: EventFolderRow[];
  summary: { databaseBytes: number; mediaFiles: number; eventFiles: number; folders: number; records: number; createdAt: string };
};

const MEDIA_DB = "eventops-media";
const EVENT_DB = "eventops-event-files";
const MAX_BACKUP_BYTES = 512 * 1024 * 1024;
const MAX_BACKUP_ENTRIES = 20_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function assertLocalDesktop() {
  if (cloudConfigured) throw new Error("Local backup and restore are disabled in Supabase mode. This will not back up or overwrite cloud data.");
  if (!("__TAURI_INTERNALS__" in window)) throw new Error("Local backup and restore are available only in the installed EventOps desktop app.");
}

function openDatabase(name: string, stores: string[]): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of stores) if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: "id" });
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error(`Could not open ${name}.`));
    request.onblocked = () => reject(new Error(`Close other EventOps windows before accessing ${name}.`));
  });
}

async function readStore<T>(dbName: string, store: string, stores: string[]): Promise<T[]> {
  const db = await openDatabase(dbName, stores);
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: unknown) => { if (!settled) { settled = true; db.close(); reject(error instanceof Error ? error : new Error(String(error))); } };
    let tx: IDBTransaction;
    try { tx = db.transaction(store, "readonly"); } catch (error) { fail(error); return; }
    const request = tx.objectStore(store).getAll();
    let rows: T[] = [];
    request.onsuccess = () => { rows = request.result as T[]; };
    request.onerror = () => fail(request.error ?? new Error(`Could not read ${store}.`));
    tx.oncomplete = () => { if (!settled) { settled = true; db.close(); resolve(rows); } };
    tx.onabort = tx.onerror = () => fail(tx.error ?? new Error(`Could not read ${store}.`));
  });
}

async function replaceStores(dbName: string, stores: string[], rowsByStore: Record<string, unknown[]>): Promise<void> {
  const db = await openDatabase(dbName, stores);
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      db.close();
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    let tx: IDBTransaction;
    try { tx = db.transaction(stores, "readwrite"); } catch (error) { fail(error); return; }
    tx.oncomplete = () => { if (!settled) { settled = true; db.close(); resolve(); } };
    tx.onabort = tx.onerror = () => fail(tx.error ?? new Error(`Could not restore ${dbName}.`));
    try {
      for (const store of stores) {
        const objectStore = tx.objectStore(store);
        objectStore.clear();
        for (const row of rowsByStore[store] ?? []) objectStore.put(row);
      }
    } catch (error) {
      try { tx.abort(); } catch { fail(error); }
    }
  });
}

function toBytes(value: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(value) as Uint8Array<ArrayBuffer>;
}

function fromBytes(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error("The SQLite database encoding is invalid.");
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}


function zipStream(files: Array<{ path: string; bytes: Uint8Array }>): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    const zip = new Zip((error, chunk, final) => {
      if (error) { reject(error); return; }
      if (chunk) { chunks.push(chunk); total += chunk.byteLength; }
      if (total > MAX_BACKUP_BYTES) { zip.terminate(); reject(new Error("Backup exceeds the 512 MB safety limit.")); return; }
      if (final) resolve(new Blob(chunks as BlobPart[], { type: "application/zip" }));
    });
    for (const file of files) {
      const entry = new ZipPassThrough(file.path);
      zip.add(entry);
      entry.push(file.bytes, true);
    }
    zip.end();
  });
}

export async function prepareWorkspaceBackup(): Promise<WorkspaceBackupPlan> {
  assertLocalDesktop();
  const databaseSnapshot = await invoke<LocalDatabaseSnapshot>("create_local_backup");
  const databaseBytes = fromBase64(databaseSnapshot.sqliteBase64);
  const [media, eventFiles, eventFolders] = await Promise.all([
    readStore<MediaRow>(MEDIA_DB, "blobs", ["blobs"]),
    readStore<EventFileRow>(EVENT_DB, "files", ["files", "folders"]),
    readStore<EventFolderRow>(EVENT_DB, "folders", ["files", "folders"]),
  ]);
  if (databaseSnapshot.schemaVersion !== 1 || !databaseSnapshot.recordCounts || typeof databaseSnapshot.recordCounts !== "object") throw new Error("The local database returned an unsupported backup snapshot.");
  const files: Array<{ path: string; bytes: Uint8Array<ArrayBuffer> }> = [{ path: "database/eventops.sqlite", bytes: databaseBytes }];
  let workspaceBytes = databaseBytes.byteLength;
  const manifest: Manifest = {
    format: "eventops-workspace-backup",
    formatVersion: 1,
    createdAt: new Date().toISOString(),
    appVersion: "0.1.2",
    schemaVersion: databaseSnapshot.schemaVersion,
    recordCounts: databaseSnapshot.recordCounts,
    database: { path: "database/eventops.sqlite", size: databaseBytes.byteLength, sha256: await sha256(databaseBytes) },
    media: [],
    eventFiles: [],
    eventFolders,
    entries: [],
  };
  for (let i = 0; i < media.length; i++) {
    const row = media[i];
    if (!row || typeof row.id !== "string" || !row.id || !(row.blob instanceof Blob) || row.blob.size > MAX_BACKUP_BYTES) throw new Error("Media Center contains invalid or oversized file data.");
    const path = `media/blobs/${i.toString().padStart(6, "0")}.bin`;
    const bytes = new Uint8Array(await row.blob.arrayBuffer());
    workspaceBytes += bytes.byteLength;
    if (workspaceBytes > MAX_BACKUP_BYTES) throw new Error("Workspace files exceed the 512 MB safety limit for a single backup.");
    files.push({ path, bytes });
    manifest.media.push({ id: row.id, path, mimeType: row.blob.type, size: bytes.byteLength });
  }
  for (let i = 0; i < eventFiles.length; i++) {
    const row = eventFiles[i];
    if (!row || typeof row.id !== "string" || !row.id || !(row.blob instanceof Blob) || row.blob.size > MAX_BACKUP_BYTES) throw new Error("Event Files contains invalid or oversized file data.");
    const path = `event-files/blobs/${i.toString().padStart(6, "0")}.bin`;
    const bytes = new Uint8Array(await row.blob.arrayBuffer());
    workspaceBytes += bytes.byteLength;
    if (workspaceBytes > MAX_BACKUP_BYTES) throw new Error("Workspace files exceed the 512 MB safety limit for a single backup.");
    files.push({ path, bytes });
    const { blob: _blob, ...metadata } = row;
    manifest.eventFiles.push({ ...metadata, path });
  }
  if (files.length + 1 > MAX_BACKUP_ENTRIES) throw new Error("Workspace contains too many files to fit in one backup.");
  const entryBytes = await Promise.all(files.map(async ({ path, bytes }) => ({ path, size: bytes.byteLength, sha256: await sha256(bytes) })));
  manifest.entries = entryBytes;
  files.push({ path: "manifest.json", bytes: toBytes(JSON.stringify(manifest, null, 2)) });
  if (files.reduce((total, entry) => total + entry.bytes.byteLength, 0) > MAX_BACKUP_BYTES) throw new Error("Workspace and backup metadata exceed the 512 MB safety limit.");
  return { fileName: `eventops-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.zip`, archive: await zipStream(files) };
}

export async function inspectWorkspaceBackup(file: File): Promise<PreparedRestore> {
  assertLocalDesktop();
  if (file.size <= 0 || file.size > MAX_BACKUP_BYTES) throw new Error("Choose a non-empty backup smaller than 512 MB.");
  const zipHeader = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (zipHeader.length !== 4 || zipHeader[0] !== 0x50 || zipHeader[1] !== 0x4b || ![0x03, 0x05, 0x07].includes(zipHeader[2]) || ![0x04, 0x06, 0x08].includes(zipHeader[3])) throw new Error("The selected file is not a valid ZIP archive.");
  const archiveBytes = new Uint8Array(await file.arrayBuffer());
  const files = extractBackupArchive(archiveBytes);
  const manifestBytes = files["manifest.json"];
  if (!manifestBytes) throw new Error("This file is missing the EventOps backup manifest.");
  if (manifestBytes.byteLength > 16 * 1024 * 1024) throw new Error("The backup manifest exceeds the 16 MB safety limit.");
  let manifest: Manifest;
  try { manifest = JSON.parse(fromBytes(manifestBytes)) as Manifest; }
  catch { throw new Error("The backup manifest is invalid or unreadable.");}
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error("The backup manifest is invalid or unreadable.");
  if (manifest.format !== "eventops-workspace-backup" || manifest.formatVersion !== 1) throw new Error("This backup format is unsupported.");
  const manifestRecord = manifest as unknown as Record<string, unknown>;
  for (const key of ["entries", "media", "eventFiles", "eventFolders"]) if (!Array.isArray(manifestRecord[key])) throw new Error("The backup manifest is incomplete.");
  if (!manifest.database || typeof manifest.database !== "object" || Array.isArray(manifest.database) || !manifest.recordCounts || typeof manifest.recordCounts !== "object" || Array.isArray(manifest.recordCounts) || typeof manifest.createdAt !== "string" || typeof manifest.appVersion !== "string" || !Number.isSafeInteger(manifest.schemaVersion)) throw new Error("The backup manifest is incomplete.");
  if (manifest.database.path !== "database/eventops.sqlite") throw new Error("The backup database path is invalid.");
  if (manifest.entries.length > MAX_BACKUP_ENTRIES || manifest.media.length > MAX_BACKUP_ENTRIES || manifest.eventFiles.length > MAX_BACKUP_ENTRIES || manifest.eventFolders.length > MAX_BACKUP_ENTRIES) throw new Error("The backup manifest exceeds archive entry limits.");
  if (manifest.schemaVersion !== 1) throw new Error(`This backup uses database schema ${manifest.schemaVersion}, which this EventOps version cannot restore.`);
  if (!Number.isSafeInteger(Date.parse(manifest.createdAt)) || manifest.createdAt.length > 64 || manifest.appVersion.length > 32) throw new Error("The backup manifest has invalid version or date metadata.");
  if (manifest.entries.some((entry) => !entry || typeof entry !== "object" || Array.isArray(entry))) throw new Error("The backup manifest contains an invalid entry.");
  const listed = await verifyBackupEntries(files, manifest.entries);
  if (typeof manifest.database.path !== "string" || typeof manifest.database.sha256 !== "string" || !safeBackupPath(manifest.database.path) || !Number.isSafeInteger(manifest.database.size) || manifest.database.size < 1 || !/^[a-f0-9]{64}$/.test(manifest.database.sha256)) throw new Error("The backup database metadata is invalid.");
  const dbBytes = files[manifest.database.path];
  if (!dbBytes || dbBytes.byteLength !== manifest.database.size || await sha256(dbBytes) !== manifest.database.sha256) throw new Error("The SQLite database in this backup failed verification.");
  const mediaPaths = new Set<string>();
  const mediaIds = new Set<string>();
  if (manifest.media.some((item) => !item || typeof item !== "object" || Array.isArray(item))) throw new Error("The backup contains invalid Media Center metadata.");
  const media: MediaRow[] = manifest.media.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item) || typeof item.path !== "string" || typeof item.id !== "string" || !item.id || item.id.length > 1024 || mediaIds.has(item.id) || !listed.has(item.path) || !item.path.startsWith("media/blobs/") || mediaPaths.has(item.path) || !Number.isSafeInteger(item.size) || item.size < 0 || !safeBackupPath(item.path) || typeof item.mimeType !== "string" || item.mimeType.length > 255) throw new Error("The backup contains invalid Media Center metadata.");
    mediaIds.add(item.id);
    mediaPaths.add(item.path);
    if (item.path === manifest.database.path) throw new Error("The backup uses the database file as a media blob.");
    const bytes = files[item.path];
    if (bytes.byteLength !== item.size) throw new Error(`Media asset ${item.id} has an unexpected file size.`);
    return { id: item.id, blob: new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: item.mimeType }) };
  });
  const eventFilePaths = new Set<string>();
  const eventFileIds = new Set<string>();
  if (manifest.eventFiles.some((item) => !item || typeof item !== "object" || Array.isArray(item))) throw new Error("The backup contains invalid Event Files metadata.");
  const eventFiles: EventFileRow[] = manifest.eventFiles.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item) || typeof item.path !== "string" || typeof item.id !== "string" || !item.id || item.id.length > 1024 || eventFileIds.has(item.id) || typeof item.eventId !== "string" || !item.eventId || item.eventId.length > 1024 || typeof item.name !== "string" || item.name.length > 1024 || typeof item.type !== "string" || item.type.length > 255 || typeof item.uploader !== "string" || item.uploader.length > 1024 || typeof item.folder !== "string" || item.folder.length > 255 || typeof item.uploadedAt !== "string" || !Number.isSafeInteger(Date.parse(item.uploadedAt)) || !listed.has(item.path) || !item.path.startsWith("event-files/blobs/") || eventFilePaths.has(item.path) || !Number.isSafeInteger(item.size) || item.size < 0 || !safeBackupPath(item.path)) throw new Error("The backup contains invalid Event Files metadata.");
    eventFileIds.add(item.id);
    eventFilePaths.add(item.path);
    if (item.path === manifest.database.path) throw new Error("The backup uses the database file as an event file.");
    const bytes = files[item.path];
    if (bytes.byteLength !== item.size) throw new Error(`Event file ${item.name} has an unexpected file size.`);
    return { id: item.id, eventId: item.eventId, name: item.name, type: item.type, size: item.size, uploadedAt: item.uploadedAt, uploader: item.uploader, folder: item.folder, blob: new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: item.type }) };
  });
  const folderIds = new Set<string>();
  if (manifest.eventFolders.some((folder) => !folder || typeof folder !== "object" || Array.isArray(folder))) throw new Error("The backup contains invalid folder metadata.");
  for (const folder of manifest.eventFolders) {
    if (!folder || typeof folder !== "object" || Array.isArray(folder) || typeof folder.id !== "string" || !folder.id || folder.id.length > 1024 || folderIds.has(folder.id) || typeof folder.eventId !== "string" || !folder.eventId || folder.eventId.length > 1024 || typeof folder.name !== "string" || !folder.name || folder.name.length > 255) throw new Error("The backup contains invalid folder metadata.");
    folderIds.add(folder.id);
  }
  const folderKeys = new Set<string>();
  for (const folder of manifest.eventFolders) {
    const key = `${folder.eventId}\0${folder.name}`;
    if (folderKeys.has(key)) throw new Error("The backup contains duplicate Event Files folders.");
    folderKeys.add(key);
  }
  const eventFoldersById = new Map(manifest.eventFolders.map((folder) => [folder.id, folder]));
  if (eventFiles.some((file) => file.folder !== "" && eventFoldersById.get(file.folder)?.eventId !== file.eventId)) throw new Error("The backup contains Event Files linked to a missing or mismatched folder.");
  if (listed.size !== mediaPaths.size + eventFilePaths.size + 1 || !listed.has(manifest.database.path) || !files[manifest.database.path]) throw new Error("The backup contains blobs not linked to file metadata.");
  const recordCounts = Object.values(manifest.recordCounts);
  const expectedTables = ["events", "tasks", "team_members", "team_departments", "team_roles", "event_crew", "event_crew_roles", "activity", "event_schedule", "cues", "media_assets", "zones", "incidents", "displays"];
  const counts = manifest.recordCounts as Record<string, unknown>;
  if (Object.keys(counts).length !== expectedTables.length || expectedTables.some((table) => typeof counts[table] !== "number" || !Number.isSafeInteger(counts[table]) || (counts[table] as number) < 0)) throw new Error("The backup has invalid database record counts.");
  const databaseCounts = await invoke<Record<string, number>>("validate_local_backup", { sqliteBase64: toBase64(dbBytes), schemaVersion: manifest.schemaVersion });
  if (expectedTables.some((table) => databaseCounts[table] !== counts[table])) throw new Error("Backup manifest record counts do not match the SQLite database.");
  return {
    sqliteBase64: toBase64(dbBytes),
    schemaVersion: manifest.schemaVersion,
    media,
    eventFiles,
    eventFolders: manifest.eventFolders,
    summary: { databaseBytes: dbBytes.byteLength, mediaFiles: media.length, eventFiles: eventFiles.length, folders: manifest.eventFolders.length, records: recordCounts.reduce((sum, count) => sum + count, 0), createdAt: manifest.createdAt },
  };
}

export async function restoreWorkspaceBackup(prepared: PreparedRestore): Promise<void> {
  assertLocalDesktop();
  // Keep an in-memory rollback copy in case a later IndexedDB write fails.
  const databaseBefore = await invoke<LocalDatabaseSnapshot>("create_local_backup");
  const [mediaBefore, eventFilesBefore, foldersBefore] = await Promise.all([
    readStore<MediaRow>(MEDIA_DB, "blobs", ["blobs"]),
    readStore<EventFileRow>(EVENT_DB, "files", ["files", "folders"]),
    readStore<EventFolderRow>(EVENT_DB, "folders", ["files", "folders"]),
  ]);
  try {
    await invoke("validate_local_backup", { sqliteBase64: prepared.sqliteBase64, schemaVersion: prepared.schemaVersion });
    const [mediaNow, eventFilesNow, foldersNow] = await Promise.all([
      readStore<MediaRow>(MEDIA_DB, "blobs", ["blobs"]),
      readStore<EventFileRow>(EVENT_DB, "files", ["files", "folders"]),
      readStore<EventFolderRow>(EVENT_DB, "folders", ["files", "folders"]),
    ]);
    const signature = (rows: Array<{ id: string; blob?: Blob }>) => JSON.stringify(rows.map(({ id, blob }) => [id, blob?.size, blob?.type]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
    const folderSignature = (rows: EventFolderRow[]) => JSON.stringify(rows.map(({ id, eventId, name }) => [id, eventId, name]).sort((a, b) => a[0].localeCompare(b[0])));
    if (signature(mediaBefore) !== signature(mediaNow) || signature(eventFilesBefore) !== signature(eventFilesNow) || folderSignature(foldersBefore) !== folderSignature(foldersNow)) throw new Error("Workspace data changed during restore preparation. Close other EventOps windows and try again.");
    await replaceStores(MEDIA_DB, ["blobs"], { blobs: prepared.media });
    await replaceStores(EVENT_DB, ["files", "folders"], { files: prepared.eventFiles, folders: prepared.eventFolders });
    await invoke("restore_local_backup", { sqliteBase64: prepared.sqliteBase64, schemaVersion: prepared.schemaVersion });
  } catch (error) {
    const failures: string[] = [];
    try { await replaceStores(MEDIA_DB, ["blobs"], { blobs: mediaBefore }); } catch (rollback) { failures.push(`Media Center rollback failed: ${String(rollback)}`); }
    try { await replaceStores(EVENT_DB, ["files", "folders"], { files: eventFilesBefore, folders: foldersBefore }); } catch (rollback) { failures.push(`Event Files rollback failed: ${String(rollback)}`); }
    try { await invoke("restore_local_backup", { sqliteBase64: databaseBefore.sqliteBase64, schemaVersion: databaseBefore.schemaVersion }); } catch (rollback) { failures.push(`SQLite rollback failed: ${String(rollback)}`); }
    if (failures.length) throw new Error(`Restore failed: ${String(error)}. ${failures.join(" ")} Please keep your backup and contact support.`);
    throw error;
  }
}

export function downloadBackupPlan(plan: WorkspaceBackupPlan, prefix = "eventops-backup") {
  const url = URL.createObjectURL(plan.archive);
  const link = document.createElement("a");
  link.href = url;
  link.download = prefix === "eventops-backup" ? plan.fileName : `${prefix}-${plan.fileName.slice("eventops-backup-".length)}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
