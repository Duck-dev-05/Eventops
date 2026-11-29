// Keeps imported bytes in IndexedDB and, when configured, syncs them to private Supabase Storage.
import { cloudConfigured, requireSupabase } from "./supabase";

const DB_NAME = "eventops-media";
const STORE = "blobs";
export const MEDIA_BUCKET = "eventops-media";

export const MAX_MEDIA_BYTES = 100 * 1024 * 1024;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open media storage."));
  });
}

export async function saveMediaBlob(id: string, blob: Blob): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({ id, blob });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error("Could not save the media file."));
    };
  });
}

export async function listLocalMediaBlobIds(): Promise<string[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).getAllKeys();
    request.onsuccess = () => {
      db.close();
      resolve(request.result.map(String));
    };
    request.onerror = () => {
      db.close();
      reject(request.error ?? new Error("Could not list local media files."));
    };
  });
}

export async function loadLocalMediaBlob(id: string): Promise<Blob | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).get(id);
    request.onsuccess = () => {
      db.close();
      resolve((request.result as { blob: Blob } | undefined)?.blob ?? null);
    };
    request.onerror = () => {
      db.close();
      reject(request.error ?? new Error("Could not read the media file."));
    };
  });
}

async function currentUserId(): Promise<string> {
  const client = requireSupabase();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  const userId = data.session?.user.id;
  if (!userId) throw new Error("Sign in to sync media files to cloud storage.");
  return userId;
}

async function putCloudBlob(path: string, blob: Blob): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.storage.from(MEDIA_BUCKET).upload(path, blob, {
    upsert: true,
    contentType: blob.type || "application/octet-stream",
    cacheControl: "3600",
  });
  if (error) throw new Error(`Could not upload file to cloud: ${error.message}`);
}

async function removeCloudBlob(path: string): Promise<void> {
  const { error } = await requireSupabase().storage.from(MEDIA_BUCKET).remove([path]);
  if (error) throw new Error(`Could not delete file from cloud: ${error.message}`);
}

export async function uploadMediaBlob(id: string, blob: Blob): Promise<void> {
  if (!cloudConfigured) return;
  await putCloudBlob(`${await currentUserId()}/${id}`, blob);
}

export async function deleteCloudMediaBlob(id: string): Promise<void> {
  if (!cloudConfigured) return;
  await removeCloudBlob(`${await currentUserId()}/${id}`);
}

function eventFilePath(eventId: string, fileId: string) {
  return `events/${eventId}/${fileId}`;
}

export async function uploadEventFileBlob(eventId: string, fileId: string, blob: Blob): Promise<void> {
  if (!cloudConfigured) return;
  await putCloudBlob(eventFilePath(eventId, fileId), blob);
}

export async function downloadEventFileBlob(eventId: string, fileId: string): Promise<Blob> {
  const { data, error } = await requireSupabase().storage.from(MEDIA_BUCKET).download(eventFilePath(eventId, fileId));
  if (error) throw new Error(`Could not download event file: ${error.message}`);
  return data;
}

export async function deleteEventFileBlob(eventId: string, fileId: string): Promise<void> {
  if (!cloudConfigured) return;
  await removeCloudBlob(eventFilePath(eventId, fileId));
}

export async function deleteLocalMediaBlob(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error("Could not remove the media file."));
    };
  });
}

export async function deleteMediaBlob(id: string): Promise<void> {
  // Remove the remote copy first; if that fails, keep the local copy for a safe retry.
  await deleteCloudMediaBlob(id);
  await deleteLocalMediaBlob(id);
}

export async function loadMediaBlob(id: string): Promise<Blob | null> {
  const local = await loadLocalMediaBlob(id);
  if (local || !cloudConfigured) return local;

  const client = requireSupabase();
  const path = `${await currentUserId()}/${id}`;
  const { data, error } = await client.storage.from(MEDIA_BUCKET).download(path);
  if (error) {
    if (error.message.toLowerCase().includes("not found") || ("statusCode" in error && String(error.statusCode) === "404")) return null;
    throw new Error(`Could not download media file from cloud: ${error.message}`);
  }
  await saveMediaBlob(id, data);
  return data;
}
