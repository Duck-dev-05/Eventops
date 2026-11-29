import { unzipSync } from "fflate";

export type BackupEntry = { path: string; size: number; sha256: string };

const MAX_BACKUP_BYTES = 512 * 1024 * 1024;
const MAX_BACKUP_ENTRIES = 20_000;

export function safeBackupPath(path: string): boolean {
  return typeof path === "string"
    && path.length > 0
    && path.length < 256
    && !path.startsWith("/")
    && !path.includes("\\")
    && !path.split("/").some((part) => !part || part === "." || part === ".." || part === "__proto__" || part === "constructor" || part === "prototype")
    && /^[a-zA-Z0-9._/-]+$/.test(path);
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Safely decompress a workspace archive while enforcing path, entry-count and expanded-size limits. */
export function extractBackupArchive(archiveBytes: Uint8Array): Record<string, Uint8Array> {
  let extractionBytes = 0;
  let unsafeEntry = false;
  let entryCount = 0;
  const archiveNames = new Set<string>();
  try {
    const files = unzipSync(archiveBytes, { filter: (entry) => {
      entryCount++;
      if (!safeBackupPath(entry.name) || archiveNames.has(entry.name) || !Number.isSafeInteger(entry.originalSize) || entry.originalSize < 0) {
        unsafeEntry = true;
        return false;
      }
      archiveNames.add(entry.name);
      extractionBytes += entry.originalSize;
      if (entryCount > MAX_BACKUP_ENTRIES || extractionBytes > MAX_BACKUP_BYTES) {
        unsafeEntry = true;
        return false;
      }
      return true;
    } });
    if (unsafeEntry) throw new Error("Backup contains unsafe paths or exceeds archive size limits.");
    return files;
  } catch (error) {
    if (error instanceof Error && error.message === "Backup contains unsafe paths or exceeds archive size limits.") throw error;
    throw new Error("The ZIP archive is corrupt or could not be safely extracted.");
  }
}

/** Validate the archive's exact file list, per-entry sizes and checksums before restoring. */
export async function verifyBackupEntries(files: Record<string, Uint8Array>, entries: BackupEntry[]): Promise<Set<string>> {
  const listed = new Set<string>();
  let totalBytes = 0;
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)
      || typeof entry.path !== "string" || typeof entry.sha256 !== "string"
      || !safeBackupPath(entry.path) || entry.path === "manifest.json" || listed.has(entry.path)
      || !Number.isSafeInteger(entry.size) || entry.size < 0
      || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
      throw new Error("The backup manifest contains an unsafe or invalid entry.");
    }
    listed.add(entry.path);
    const bytes = files[entry.path];
    if (!bytes || bytes.byteLength !== entry.size || await sha256(bytes) !== entry.sha256) {
      throw new Error(`Backup verification failed for ${entry.path}. The archive may be damaged.`);
    }
    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_BACKUP_BYTES) throw new Error("Backup expands beyond the 512 MB safety limit.");
  }
  if (Object.keys(files).some((path) => path !== "manifest.json" && !listed.has(path))) {
    throw new Error("Backup contains files not listed in its manifest.");
  }
  if (entries.length !== Object.keys(files).length - 1) {
    throw new Error("Backup manifest does not list exactly the archive files.");
  }
  return listed;
}
