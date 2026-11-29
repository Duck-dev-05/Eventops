import { Zip, ZipPassThrough } from "fflate";
import { extractBackupArchive, sha256, verifyBackupEntries, type BackupEntry } from "./backup-validation";
import { MEDIA_BUCKET } from "./mediaFiles";
import { requireSupabase } from "./supabase";
import { CLOUD_BACKUP_TABLES, remapCloudBackupRows, type CloudBackupSummary, type CloudTables, type DbRow, type PreparedCloudRestore, type TableName } from "./cloud-backup-restore";
export type { CloudBackupSummary, PreparedCloudRestore } from "./cloud-backup-restore";

const CLOUD_BACKUP_ROOT = "cloud-backups";
const FORMAT = "eventops-cloud-backup" as const;
const FORMAT_VERSION = 1;
const MAX_BACKUP_BYTES = 512 * 1024 * 1024;
const MAX_ENTRIES = 20_000;
const CHUNK_BYTES = 40 * 1024 * 1024;
const PAGE_SIZE = 500;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

const TABLES = CLOUD_BACKUP_TABLES;
const ORDER_KEYS: Record<TableName, string[]> = {
  events: ["id"], tasks: ["id"], team_members: ["id"], team_departments: ["id"], team_roles: ["id"],
  event_crew: ["event_id", "member_id"], event_crew_roles: ["event_id", "member_id", "role_id"], activity: ["id"],
  event_schedule: ["id"], cues: ["id"], media_assets: ["id"], zones: ["id"], incidents: ["id"], displays: ["id"],
  event_files: ["id"], event_file_folders: ["id"],
};

interface CloudPart { path: string; size: number; sha256: string }
interface StoredManifest extends CloudBackupSummary {
  format: typeof FORMAT;
  formatVersion: number;
  ownerId: string;
  partsList: CloudPart[];
}
interface ArchiveManifest {
  format: typeof FORMAT;
  formatVersion: number;
  createdAt: string;
  appVersion: string;
  tables: TableName[];
  recordCounts: Record<TableName, number>;
  media: Array<{ id: string; path: string; mimeType: string }>;
  eventFiles: Array<{ id: string; eventId: string; path: string; type: string }>;
  entries: BackupEntry[];
}
interface ArchiveFile { path: string; bytes: Uint8Array<ArrayBuffer> }
function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function getUserId(): Promise<string> {
  const { data, error } = await requireSupabase().auth.getUser();
  if (error) throw new Error(`Could not verify the signed-in Supabase user: ${error.message}`);
  if (!data.user) throw new Error("Sign in to Supabase before using cloud backup.");
  return data.user.id;
}

function objectPath(userId: string, backupId: string, name: string) {
  return `${userId}/${CLOUD_BACKUP_ROOT}/${backupId}/${name}`;
}

function readBlob(dbName: string, path: string): Promise<Blob> {
  return requireSupabase().storage.from(MEDIA_BUCKET).download(path).then(({ data, error }) => {
    if (error || !data) throw new Error(`Could not read cloud file ${dbName}: ${error?.message ?? "file unavailable"}`);
    return data;
  });
}

async function collectTables(): Promise<CloudTables> {
  const client = requireSupabase();
  const pairs = await Promise.all(TABLES.map(async (name) => {
    const rows: DbRow[] = [];
    let offset = 0;
    while (true) {
      let query = client.from(name).select("*");
      for (const key of ORDER_KEYS[name]) query = query.order(key, { ascending: true });
      const { data, error } = await query.range(offset, offset + PAGE_SIZE - 1);
      if (error) throw new Error(`Could not include cloud table ${name} in backup: ${error.message}`);
      const page = (data ?? []) as DbRow[];
      rows.push(...page);
      if (rows.length > 100_000) throw new Error(`Cloud table ${name} exceeds the backup safety limit.`);
      if (page.length < PAGE_SIZE) break;
      offset += page.length;
    }
    return [name, rows] as const;
  }));
  return Object.fromEntries(pairs) as CloudTables;
}

function zipFiles(files: ArchiveFile[]): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    const zip = new Zip((error, chunk, final) => {
      if (error) { reject(error); return; }
      if (chunk) {
        size += chunk.byteLength;
        if (size > MAX_BACKUP_BYTES) { zip.terminate(); reject(new Error("Cloud backup ZIP exceeds the 512 MB safety limit.")); return; }
        chunks.push(chunk);
      }
      if (final) {
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const part of chunks) { bytes.set(part, offset); offset += part.byteLength; }
        resolve(bytes as Uint8Array<ArrayBuffer>);
      }
    });
    for (const file of files) {
      const entry = new ZipPassThrough(file.path);
      zip.add(entry);
      entry.push(file.bytes, true);
    }
    zip.end();
  });
}

function downloadBytes(bytes: Uint8Array, filename: string) {
  const url = URL.createObjectURL(new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: "application/zip" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function createCloudBackup(onProgress?: (message: string) => void): Promise<CloudBackupSummary> {
  const client = requireSupabase();
  const userId = await getUserId();
  onProgress?.("Reading cloud workspace records…");
  const tables = await collectTables();
  const files: ArchiveFile[] = [{ path: "cloud-data.json", bytes: encoder.encode(JSON.stringify(tables)) as Uint8Array<ArrayBuffer> }];
  const archiveManifest: ArchiveManifest = {
    format: FORMAT, formatVersion: FORMAT_VERSION, createdAt: new Date().toISOString(), appVersion: "0.1.2", tables: [...TABLES],
    recordCounts: Object.fromEntries(TABLES.map((name) => [name, tables[name].length])) as Record<TableName, number>,
    media: [], eventFiles: [], entries: [],
  };
  let expandedBytes = files[0].bytes.byteLength;
  const mediaRows = tables.media_assets;
  const eventFileRows = tables.event_files;
  if (mediaRows.length + eventFileRows.length + 2 > MAX_ENTRIES) throw new Error("Cloud workspace has too many files for one backup.");
  let fileIndex = 0;
  onProgress?.(`Downloading ${mediaRows.length + eventFileRows.length} cloud files…`);
  for (const row of mediaRows) {
    const id = text(row.id);
    if (!id) throw new Error("Cloud media metadata contains an invalid ID.");
    const blob = await readBlob("Media Center file", `${userId}/${id}`);
    const path = `media/blobs/${(fileIndex++).toString().padStart(6, "0")}.bin`;
    const bytes = new Uint8Array(await blob.arrayBuffer()) as Uint8Array<ArrayBuffer>;
    expandedBytes += bytes.byteLength;
    if (expandedBytes > MAX_BACKUP_BYTES) throw new Error("Cloud workspace expands beyond the 512 MB backup safety limit.");
    files.push({ path, bytes });
    archiveManifest.media.push({ id, path, mimeType: blob.type || "application/octet-stream" });
  }
  for (const row of eventFileRows) {
    const id = text(row.id), eventId = text(row.event_id), name = text(row.name);
    if (!id || !eventId || !name) throw new Error("Event Files metadata contains an invalid record.");
    const blob = await readBlob(name, `events/${eventId}/${id}`);
    if (!Number.isSafeInteger(row.size) || blob.size !== Number(row.size)) throw new Error(`Event File ${name} does not match its cloud metadata size.`);
    const path = `event-files/blobs/${(fileIndex++).toString().padStart(6, "0")}.bin`;
    const bytes = new Uint8Array(await blob.arrayBuffer()) as Uint8Array<ArrayBuffer>;
    expandedBytes += bytes.byteLength;
    if (expandedBytes > MAX_BACKUP_BYTES) throw new Error("Cloud workspace expands beyond the 512 MB backup safety limit.");
    files.push({ path, bytes });
    archiveManifest.eventFiles.push({ id, eventId, path, type: text(row.file_type) || blob.type || "application/octet-stream" });
  }
  if (files.length + 1 > MAX_ENTRIES) throw new Error("Cloud workspace has too many files for one backup.");
  archiveManifest.entries = await Promise.all(files.map(async ({ path, bytes }) => ({ path, size: bytes.byteLength, sha256: await sha256(bytes) })));
  files.push({ path: "manifest.json", bytes: encoder.encode(JSON.stringify(archiveManifest)) as Uint8Array<ArrayBuffer> });
  onProgress?.("Packing and uploading private ZIP backup…");
  const zipBytes = await zipFiles(files);
  const backupId = crypto.randomUUID();
  const parts: CloudPart[] = [];
  const uploaded: string[] = [];
  try {
    for (let offset = 0, index = 0; offset < zipBytes.byteLength; offset += CHUNK_BYTES, index++) {
      const part = zipBytes.subarray(offset, Math.min(offset + CHUNK_BYTES, zipBytes.byteLength));
      const path = objectPath(userId, backupId, `part-${String(index).padStart(4, "0")}.bin`);
      const { error } = await client.storage.from(MEDIA_BUCKET).upload(path, part, { upsert: false, contentType: "application/octet-stream", cacheControl: "3600" });
      if (error) throw new Error(`Could not upload cloud backup part ${index + 1}: ${error.message}`);
      uploaded.push(path);
      parts.push({ path: `part-${String(index).padStart(4, "0")}.bin`, size: part.byteLength, sha256: await sha256(part) });
    }
    const summary: CloudBackupSummary = {
      id: backupId, createdAt: archiveManifest.createdAt, appVersion: archiveManifest.appVersion, totalBytes: zipBytes.byteLength,
      records: Object.values(archiveManifest.recordCounts).reduce((sum, count) => sum + count, 0), eventCount: tables.events.length,
      mediaFiles: mediaRows.length, eventFiles: eventFileRows.length, parts: parts.length,
    };
    const manifest: StoredManifest = { format: FORMAT, formatVersion: FORMAT_VERSION, ownerId: userId, ...summary, partsList: parts };
    const manifestPath = objectPath(userId, backupId, "manifest.json");
    const { error } = await client.storage.from(MEDIA_BUCKET).upload(manifestPath, encoder.encode(JSON.stringify(manifest)), { upsert: false, contentType: "application/json", cacheControl: "3600" });
    if (error) throw new Error(`Could not finalize cloud backup: ${error.message}`);
    uploaded.push(manifestPath);
    return summary;
  } catch (error) {
    if (uploaded.length) {
      const { error: cleanupError } = await client.storage.from(MEDIA_BUCKET).remove(uploaded);
      if (cleanupError) throw new Error(`Cloud backup upload failed: ${String(error)}. Partial backup cleanup also failed: ${cleanupError.message}`);
    }
    throw error;
  }
}

function parseStoredManifest(value: unknown, id: string, ownerId: string): StoredManifest {
  if (!record(value) || value.format !== FORMAT || value.formatVersion !== FORMAT_VERSION || value.id !== id || value.ownerId !== ownerId
    || typeof value.createdAt !== "string" || !Number.isSafeInteger(Date.parse(value.createdAt)) || typeof value.appVersion !== "string"
    || !Number.isSafeInteger(value.totalBytes) || (value.totalBytes as number) <= 0 || (value.totalBytes as number) > MAX_BACKUP_BYTES
    || !Number.isSafeInteger(value.records) || !Number.isSafeInteger(value.eventCount) || !Number.isSafeInteger(value.mediaFiles) || !Number.isSafeInteger(value.eventFiles)
    || !Array.isArray(value.partsList) || value.partsList.length < 1 || value.partsList.length > 16 || value.parts !== value.partsList.length) {
    throw new Error("Cloud backup metadata is invalid or unsupported.");
  }
  const names = new Set<string>();
  let bytes = 0;
  for (const part of value.partsList) {
    const expectedPath = `part-${String(names.size).padStart(4, "0")}.bin`;
    if (!record(part) || typeof part.path !== "string" || part.path !== expectedPath || names.has(part.path)
      || !Number.isSafeInteger(part.size) || (part.size as number) < 1 || (part.size as number) > CHUNK_BYTES
      || typeof part.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(part.sha256)) throw new Error("Cloud backup part metadata is invalid.");
    if (names.size > 0 && bytes % CHUNK_BYTES !== 0) throw new Error("Cloud backup has an incomplete storage part.");
    names.add(part.path);
    bytes += part.size as number;
  }
  if (bytes !== value.totalBytes || [...value.partsList].slice(0, -1).some((part) => part.size !== CHUNK_BYTES)) throw new Error("Cloud backup part sizes do not match the manifest.");
  return value as unknown as StoredManifest;
}

async function readStoredManifest(userId: string, id: string): Promise<StoredManifest> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Cloud backup ID is invalid.");
  const blob = await readBlob("backup manifest", objectPath(userId, id, "manifest.json"));
  if (blob.size > 1024 * 1024) throw new Error("Cloud backup manifest is too large.");
  let value: unknown;
  try { value = JSON.parse(decoder.decode(await blob.arrayBuffer())); }
  catch { throw new Error("Cloud backup manifest is unreadable."); }
  return parseStoredManifest(value, id, userId);
}

export async function listCloudBackups(): Promise<CloudBackupSummary[]> {
  const client = requireSupabase();
  const userId = await getUserId();
  const root = `${userId}/${CLOUD_BACKUP_ROOT}`;
  const folders: string[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await client.storage.from(MEDIA_BUCKET).list(root, { limit: 100, offset, sortBy: { column: "name", order: "desc" } });
    if (error) throw new Error(`Could not list cloud backups: ${error.message}`);
    const page = data ?? [];
    for (const item of page) if (item.id == null && /^[0-9a-f-]{36}$/i.test(item.name)) folders.push(item.name);
    if (page.length < 100) break;
  }
  const results = await Promise.all(folders.map(async (id) => {
    try { return await readStoredManifest(userId, id); }
    catch { return null; }
  }));
  return results.filter((item): item is StoredManifest => item !== null)
    .map(({ id, createdAt, appVersion, totalBytes, records, eventCount, mediaFiles, eventFiles, parts }) => ({ id, createdAt, appVersion, totalBytes, records, eventCount, mediaFiles, eventFiles, parts }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function downloadZip(userId: string, manifest: StoredManifest, onProgress?: (message: string) => void): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array[] = [];
  for (let index = 0; index < manifest.partsList.length; index++) {
    const partInfo = manifest.partsList[index];
    onProgress?.(`Downloading backup part ${index + 1} of ${manifest.partsList.length}…`);
    const blob = await readBlob("backup ZIP part", objectPath(userId, manifest.id, partInfo.path));
    if (blob.size !== partInfo.size) throw new Error(`Cloud backup part ${index + 1} has an unexpected size.`);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (await sha256(bytes) !== partInfo.sha256) throw new Error(`Cloud backup part ${index + 1} failed its checksum.`);
    parts.push(bytes);
  }
  const zip = new Uint8Array(manifest.totalBytes);
  let offset = 0;
  for (const part of parts) { zip.set(part, offset); offset += part.byteLength; }
  if (offset !== zip.byteLength) throw new Error("Cloud backup download is incomplete.");
  return zip as Uint8Array<ArrayBuffer>;
}

async function parseArchive(zipBytes: Uint8Array, summary: CloudBackupSummary): Promise<PreparedCloudRestore> {
  const files = extractBackupArchive(zipBytes);
  const manifestBytes = files["manifest.json"];
  const dataBytes = files["cloud-data.json"];
  if (!manifestBytes || !dataBytes || manifestBytes.byteLength > 16 * 1024 * 1024) throw new Error("Cloud backup is missing its manifest or database snapshot.");
  let manifest: ArchiveManifest;
  let tablesValue: unknown;
  try {
    manifest = JSON.parse(decoder.decode(manifestBytes)) as ArchiveManifest;
    tablesValue = JSON.parse(decoder.decode(dataBytes));
  } catch { throw new Error("Cloud backup contains unreadable metadata."); }
  if (!record(manifest) || manifest.format !== FORMAT || manifest.formatVersion !== FORMAT_VERSION || !Array.isArray(manifest.tables)
    || TABLES.some((name) => !manifest.tables.includes(name)) || manifest.tables.length !== TABLES.length
    || !record(tablesValue) || !record(manifest.recordCounts) || !Array.isArray(manifest.entries)
    || !Array.isArray(manifest.media) || !Array.isArray(manifest.eventFiles)) throw new Error("Cloud backup format is unsupported or incomplete.");
  const tables = {} as CloudTables;
  for (const name of TABLES) {
    const rows = (tablesValue as Record<string, unknown>)[name];
    if (!Array.isArray(rows) || rows.length > 100_000 || rows.some((row) => !record(row)) || manifest.recordCounts[name] !== rows.length) throw new Error(`Cloud backup table ${name} is invalid.`);
    tables[name] = rows as DbRow[];
  }
  const listed = await verifyBackupEntries(files, manifest.entries);
  const allEntries = new Set(manifest.entries.map((item) => item.path));
  if (!allEntries.has("cloud-data.json") || allEntries.size !== Object.keys(files).length - 1) throw new Error("Cloud backup file list is incomplete.");
  const mediaPaths = new Set<string>();
  const mediaIds = new Set<string>();
  const media = manifest.media.map((item) => {
    if (!record(item) || typeof item.id !== "string" || !item.id || mediaIds.has(item.id) || typeof item.path !== "string"
      || !listed.has(item.path) || !item.path.startsWith("media/blobs/") || mediaPaths.has(item.path)
      || typeof item.mimeType !== "string" || item.mimeType.length > 255) throw new Error("Cloud backup has invalid media file metadata.");
    mediaIds.add(item.id); mediaPaths.add(item.path);
    const bytes = files[item.path];
    return { id: item.id, blob: new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: item.mimeType }) };
  });
  const eventFilePaths = new Set<string>();
  const eventFileIds = new Set<string>();
  const eventFiles = manifest.eventFiles.map((item) => {
    if (!record(item) || typeof item.id !== "string" || !item.id || eventFileIds.has(item.id) || typeof item.eventId !== "string" || !item.eventId
      || typeof item.path !== "string" || !listed.has(item.path) || !item.path.startsWith("event-files/blobs/") || eventFilePaths.has(item.path)
      || typeof item.type !== "string" || item.type.length > 255) throw new Error("Cloud backup has invalid Event Files metadata.");
    eventFileIds.add(item.id); eventFilePaths.add(item.path);
    const row = tables.event_files.find((candidate) => candidate.id === item.id && candidate.event_id === item.eventId);
    if (!row || !Number.isSafeInteger(row.size) || (row.size as number) !== files[item.path].byteLength) throw new Error("Cloud backup Event Files metadata does not match its file.");
    const bytes = files[item.path];
    return { id: item.id, eventId: item.eventId, name: text(row.name), type: item.type, size: bytes.byteLength, uploadedAt: text(row.uploaded_at), uploader: text(row.uploader), folder: text(row.folder), blob: new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: item.type }) };
  });
  if (media.length !== tables.media_assets.length || media.some(({ id }) => !tables.media_assets.some((row) => row.id === id))) throw new Error("Cloud backup is missing one or more Media Center files.");
  if (eventFiles.length !== tables.event_files.length || eventFiles.some(({ id }) => !tables.event_files.some((row) => row.id === id))) throw new Error("Cloud backup is missing one or more Event Files.");
  if (listed.size !== mediaPaths.size + eventFilePaths.size + 1 || !listed.has("cloud-data.json")) throw new Error("Cloud backup contains unlinked or missing file data.");
  const folders = tables.event_file_folders;
  if (folders.some((folder) => typeof folder.id !== "string" || typeof folder.event_id !== "string" || typeof folder.name !== "string")) throw new Error("Cloud backup folder metadata is invalid.");
  if (new Set(folders.map((folder) => folder.id)).size !== folders.length) throw new Error("Cloud backup contains duplicate Event Files folders.");
  const folderById = new Map(folders.map((folder) => [folder.id, folder]));
  if (folders.some((folder) => !tables.events.some((event) => event.id === folder.event_id))
    || eventFiles.some((file) => file.folder && folderById.get(file.folder)?.event_id !== file.eventId)
    || eventFiles.some((file) => !tables.events.some((event) => event.id === file.eventId))) throw new Error("Cloud backup has Event Files linked to a missing or mismatched event or folder.");
  if (summary.eventCount !== tables.events.length || summary.records !== TABLES.reduce((sum, name) => sum + tables[name].length, 0)
    || summary.mediaFiles !== media.length || summary.eventFiles !== eventFiles.length) throw new Error("Cloud backup summary does not match its contents.");
  return { summary, tables, media, eventFiles, eventFolders: folders };
}

export async function prepareCloudRestore(id: string, onProgress?: (message: string) => void): Promise<PreparedCloudRestore> {
  const userId = await getUserId();
  const manifest = await readStoredManifest(userId, id);
  const summary: CloudBackupSummary = { id: manifest.id, createdAt: manifest.createdAt, appVersion: manifest.appVersion, totalBytes: manifest.totalBytes, records: manifest.records, eventCount: manifest.eventCount, mediaFiles: manifest.mediaFiles, eventFiles: manifest.eventFiles, parts: manifest.parts };
  const bytes = await downloadZip(userId, manifest, onProgress);
  onProgress?.("Verifying ZIP archive and cloud file checksums…");
  return await parseArchive(bytes, summary);
}

export async function downloadCloudBackupZip(id: string, onProgress?: (message: string) => void): Promise<void> {
  const userId = await getUserId();
  const manifest = await readStoredManifest(userId, id);
  const zip = await downloadZip(userId, manifest, onProgress);
  const summary: CloudBackupSummary = { id: manifest.id, createdAt: manifest.createdAt, appVersion: manifest.appVersion, totalBytes: manifest.totalBytes, records: manifest.records, eventCount: manifest.eventCount, mediaFiles: manifest.mediaFiles, eventFiles: manifest.eventFiles, parts: manifest.parts };
  await parseArchive(zip, summary);
  downloadBytes(zip, `eventops-cloud-backup-${manifest.createdAt.slice(0, 10)}.zip`);
}

const RESTORE_ORDER: TableName[] = ["events", "team_members", "team_departments", "team_roles", "event_crew", "event_crew_roles", "tasks", "event_schedule", "activity", "media_assets", "cues", "zones", "incidents", "displays", "event_file_folders", "event_files"];

async function insertRows(table: TableName, rows: DbRow[]) {
  const client = requireSupabase();
  for (let offset = 0; offset < rows.length; offset += 200) {
    const { error } = await client.from(table).insert(rows.slice(offset, offset + 200));
    if (error) throw new Error(`Could not restore ${table}: ${error.message}`);
  }
}

export async function restoreCloudBackupAsCopies(prepared: PreparedCloudRestore, onProgress?: (message: string) => void): Promise<number> {
  const client = requireSupabase();
  const userId = await getUserId();
  const { rows, media, eventFiles } = remapCloudBackupRows(prepared, userId);
  const uploaded: string[] = [];
  const completedTables: TableName[] = [];
  try {
    for (const table of RESTORE_ORDER) {
      onProgress?.(`Restoring ${table.replace(/_/g, " ")}…`);
      completedTables.push(table);
      await insertRows(table, rows[table]);
      if (table === "events") {
        for (const item of media) {
          const path = `${userId}/${item.id}`;
          const { error } = await client.storage.from(MEDIA_BUCKET).upload(path, item.blob, { upsert: false, contentType: item.blob.type || "application/octet-stream", cacheControl: "3600" });
          if (error) throw new Error(`Could not restore a Media Center file: ${error.message}`);
          uploaded.push(path);
        }
        for (const item of eventFiles) {
          const path = `events/${item.eventId}/${item.id}`;
          const { error } = await client.storage.from(MEDIA_BUCKET).upload(path, item.blob, { upsert: false, contentType: item.type, cacheControl: "3600" });
          if (error) throw new Error(`Could not restore Event File ${item.name}: ${error.message}`);
          uploaded.push(path);
        }
      }
    }
    return prepared.tables.events.length;
  } catch (error) {
    const rollbackErrors: string[] = [];
    if (uploaded.length) {
      const { error: removeError } = await client.storage.from(MEDIA_BUCKET).remove(uploaded);
      if (removeError) rollbackErrors.push(`Uploaded file cleanup failed: ${removeError.message}`);
    }
    const restoredEventIds = rows.events.map((row) => row.id).filter((id): id is string => typeof id === "string");
    for (const table of [...completedTables].reverse()) {
      let cleanup;
      if (table === "event_crew" || table === "event_crew_roles") {
        if (!restoredEventIds.length) continue;
        cleanup = await client.from(table).delete().in("event_id", restoredEventIds);
      } else {
        const ids = rows[table].map((row) => row.id).filter((id): id is string => typeof id === "string");
        if (!ids.length) continue;
        cleanup = await client.from(table).delete().in("id", ids);
      }
      if (cleanup.error) rollbackErrors.push(`${table} cleanup failed: ${cleanup.error.message}`);
    }
    if (rollbackErrors.length) throw new Error(`Cloud restore failed: ${String(error)}. Some newly created copies could not be cleaned up: ${rollbackErrors.join("; ")}`);
    throw error;
  }
}
