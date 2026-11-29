import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { zipSync } from "fflate";
import { extractBackupArchive, safeBackupPath, verifyBackupEntries } from "./backup-validation.ts";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const bytes = (value) => new TextEncoder().encode(value);

test("workspace ZIP extraction round-trips files and rejects corrupt archives", () => {
  const db = bytes("sqlite snapshot");
  const media = bytes("media bytes");
  const archive = zipSync({ "database/eventops.sqlite": db, "media/blobs/000001.bin": media, "manifest.json": bytes("manifest") });
  const extracted = extractBackupArchive(archive);
  assert.deepEqual(extracted["database/eventops.sqlite"], db);
  assert.deepEqual(extracted["media/blobs/000001.bin"], media);
  assert.deepEqual(extracted["manifest.json"], bytes("manifest"));
  assert.throws(() => extractBackupArchive(bytes("not a zip")), /corrupt or could not be safely extracted/);
});

test("workspace ZIP extraction rejects unsafe entry paths", () => {
  const archive = zipSync({ "../outside.txt": bytes("unsafe") });
  assert.throws(() => extractBackupArchive(archive), /unsafe paths/);
});

test("backup entry verification accepts exact listed files and hashes", async () => {
  const database = bytes("sqlite snapshot");
  const media = bytes("media bytes");
  const files = { "database/eventops.sqlite": database, "media/blobs/000001.bin": media, "manifest.json": bytes("manifest") };
  const entries = [
    { path: "database/eventops.sqlite", size: database.length, sha256: digest(database) },
    { path: "media/blobs/000001.bin", size: media.length, sha256: digest(media) },
  ];
  const listed = await verifyBackupEntries(files, entries);
  assert.deepEqual([...listed].sort(), entries.map(({ path }) => path).sort());
});

test("backup entry verification rejects tampered bytes and incorrect sizes", async () => {
  const original = bytes("original");
  const files = { "database/eventops.sqlite": bytes("tampered"), "manifest.json": bytes("manifest") };
  await assert.rejects(
    verifyBackupEntries(files, [{ path: "database/eventops.sqlite", size: original.length, sha256: digest(original) }]),
    /Backup verification failed/,
  );
  await assert.rejects(
    verifyBackupEntries({ "database/eventops.sqlite": original, "manifest.json": bytes("manifest") }, [{ path: "database/eventops.sqlite", size: original.length + 1, sha256: digest(original) }]),
    /Backup verification failed/,
  );
});

test("backup entry verification rejects traversal, duplicate, and unlisted paths", async () => {
  const data = bytes("db");
  const hash = digest(data);
  const entry = { path: "database/eventops.sqlite", size: data.length, sha256: hash };
  assert.equal(safeBackupPath("database/eventops.sqlite"), true);
  for (const path of ["../outside", "/absolute", "database\\file", "database//file", "constructor/prototype"]) {
    assert.equal(safeBackupPath(path), false, `expected ${path} to be rejected`);
  }
  await assert.rejects(verifyBackupEntries({ "database/eventops.sqlite": data, "manifest.json": bytes("m") }, [entry, entry]), /unsafe or invalid entry/);
  await assert.rejects(verifyBackupEntries({ "database/eventops.sqlite": data, "extra.bin": data, "manifest.json": bytes("m") }, [entry]), /not listed/);
});
