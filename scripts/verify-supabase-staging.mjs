import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const PRODUCTION_PROJECT_REF = "jwjzeppblhjuxbwmlock";
const REQUIRED_ACK = "YES_I_UNDERSTAND_STAGING_DATA_WILL_BE_CREATED_AND_DELETED";
const env = process.env;
const url = env.EVENTOPS_STAGING_URL;
const projectRef = env.EVENTOPS_STAGING_PROJECT_REF;
const publishableKey = env.EVENTOPS_STAGING_PUBLISHABLE_KEY;
const ownerEmail = env.EVENTOPS_STAGING_OWNER_EMAIL;
const ownerPassword = env.EVENTOPS_STAGING_OWNER_PASSWORD;
const otherEmail = env.EVENTOPS_STAGING_OTHER_EMAIL;
const otherPassword = env.EVENTOPS_STAGING_OTHER_PASSWORD;

function requireValue(name, value) {
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function noError(label, result) {
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data;
}

function clientForUser() {
  return createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

const assertProject = () => {
  requireValue("EVENTOPS_STAGING_URL", url);
  requireValue("EVENTOPS_STAGING_PROJECT_REF", projectRef);
  requireValue("EVENTOPS_STAGING_PUBLISHABLE_KEY", publishableKey);
  requireValue("EVENTOPS_STAGING_OWNER_EMAIL", ownerEmail);
  requireValue("EVENTOPS_STAGING_OWNER_PASSWORD", ownerPassword);
  requireValue("EVENTOPS_STAGING_OTHER_EMAIL", otherEmail);
  requireValue("EVENTOPS_STAGING_OTHER_PASSWORD", otherPassword);
  if (env.EVENTOPS_STAGING_ALLOW_MUTATIONS !== REQUIRED_ACK) {
    throw new Error("Refusing to write. Set EVENTOPS_STAGING_ALLOW_MUTATIONS to the exact staging-only acknowledgement shown in docs/README.md.");
  }
  const parsed = new URL(url);
  const actualRef = parsed.hostname.split(".")[0];
  if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".supabase.co")) {
    throw new Error("Staging URL must be an HTTPS Supabase project URL.");
  }
  if (!/^[a-z0-9]{20}$/.test(projectRef) || actualRef !== projectRef) {
    throw new Error("Staging project ref does not match the Supabase URL hostname.");
  }
  if (projectRef === PRODUCTION_PROJECT_REF) {
    throw new Error("Refusing to run against the known EventOps Production project.");
  }
  if (ownerEmail.toLowerCase() === otherEmail.toLowerCase()) {
    throw new Error("Provide two distinct disposable staging accounts to test isolation.");
  }
};

assertProject();

const owner = clientForUser();
const other = clientForUser();
const runId = randomUUID();
const ids = {
  event: `eventops-staging-check-${runId}`,
  member: `eventops-staging-member-${runId}`,
  department: `eventops-staging-department-${runId}`,
  task: `eventops-staging-task-${runId}`,
  schedule1: `eventops-staging-schedule-a-${runId}`,
  schedule2: `eventops-staging-schedule-b-${runId}`,
  cue1: `eventops-staging-cue-a-${runId}`,
  cue2: `eventops-staging-cue-b-${runId}`,
  media: `eventops-staging-media-${runId}`,
  zone: `eventops-staging-zone-${runId}`,
  incident: `eventops-staging-incident-${runId}`,
  display: `eventops-staging-display-${runId}`,
  folder: `eventops-staging-folder-${runId}`,
  eventFile: `eventops-staging-file-${runId}`,
  storageMedia: `${runId}-media.bin`,
  storageEventFile: `${runId}-event-file.bin`,
  backupId: runId,
  backupObject: `${ownerEmail.length}-${runId}.json`,
};
const uploadedOwnerPaths = [];
const uploadedOtherPaths = [];
const created = new Set();
const checks = [];
let ownerId = "";
let otherId = "";
let cleanupFailures = 0;

async function check(label, action) {
  await action();
  checks.push(label);
  console.log(`PASS ${label}`);
}

async function signIn(client, email, password, label) {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(`${label} sign-in failed. Check the disposable staging account and password.`);
  return data.user.id;
}

try {
  ownerId = await signIn(owner, ownerEmail, ownerPassword, "Owner");
  otherId = await signIn(other, otherEmail, otherPassword, "Second user");
  if (ownerId === otherId) throw new Error("The two staging credentials resolved to the same Auth user.");
  console.log(`Target verified: staging project ${projectRef}; no credential values will be printed.`);

  await check("owner can create an isolated staging event and owner membership", async () => {
    noError("Create test event", await owner.from("events").insert({ id: ids.event, name: "EventOps staging verification", owner_id: ownerId }));
    created.add("events");
    const membership = noError("Read owner membership", await owner.from("event_members").select("event_id,role").eq("event_id", ids.event).eq("user_id", ownerId).maybeSingle());
    assert.equal(membership?.role, "owner");
  });

  await check("owner can create representative event records", async () => {
    created.add("event_records");
    noError("Create team member", await owner.from("team_members").insert({ id: ids.member, name: "Disposable staging crew", created_by: ownerId }));
    noError("Create department", await owner.from("team_departments").insert({ id: ids.department, event_id: ids.event, name: "Staging", coordinator_id: ids.member }));
    noError("Assign crew", await owner.from("event_crew").insert({ event_id: ids.event, member_id: ids.member, department_id: ids.department }));
    noError("Create task", await owner.from("tasks").insert({ id: ids.task, title: "Disposable staging task", event_id: ids.event }));
    noError("Create schedule items", await owner.from("event_schedule").insert([
      { id: ids.schedule1, event_id: ids.event, name: "A", start_time: "09:00", position: 1 },
      { id: ids.schedule2, event_id: ids.event, name: "B", start_time: "10:00", position: 2 },
    ]));
    noError("Create cues", await owner.from("cues").insert([
      { id: ids.cue1, position: 1, cue: "Disposable active", status: "next", owner_id: ownerId },
      { id: ids.cue2, position: 2, cue: "Disposable queued", status: "queued", owner_id: ownerId },
    ]));
    noError("Create Media Center metadata", await owner.from("media_assets").insert({ id: ids.media, name: "Staging verification binary", owner_id: ownerId }));
    noError("Create live-ops records", await owner.from("zones").insert({ id: ids.zone, zone: "Staging verification", owner_id: ownerId }));
    noError("Create incident", await owner.from("incidents").insert({ id: ids.incident, title: "Staging verification", owner_id: ownerId }));
    noError("Create display", await owner.from("displays").insert({ id: ids.display, order_no: 900, name: "Staging verification", short_name: "TEST", owner_id: ownerId }));
    noError("Create Event Files folder", await owner.from("event_file_folders").insert({ id: ids.folder, event_id: ids.event, name: "Staging verification" }));
    noError("Create Event Files metadata", await owner.from("event_files").insert({ id: ids.eventFile, event_id: ids.event, name: "staging-check.bin", file_type: "application/octet-stream", size: 10, folder: ids.folder }));
    noError("Create activity row", await owner.from("activity").insert({ id: `eventops-staging-activity-${runId}`, event_id: ids.event, actor: "staging verifier", action: "created disposable check", time_label: "test" }));
  });

  await check("atomic cue advancement RPC transitions only the test cues", async () => {
    noError("Advance staging cue", await owner.rpc("advance_cue", { current_cue_id: ids.cue1, next_cue_id: ids.cue2 }));
    const rows = noError("Read staging cues", await owner.from("cues").select("id,status").in("id", [ids.cue1, ids.cue2]));
    assert.deepEqual(Object.fromEntries(rows.map((row) => [row.id, row.status])), { [ids.cue1]: "done", [ids.cue2]: "next" });
  });

  await check("atomic schedule swap RPC exchanges only the test schedule", async () => {
    noError("Swap staging schedule", await owner.rpc("swap_schedule_items", { target_event_id: ids.event, first_id: ids.schedule1, second_id: ids.schedule2 }));
    const rows = noError("Read staging schedule", await owner.from("event_schedule").select("id,start_time,position").in("id", [ids.schedule1, ids.schedule2]));
    const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
    assert.equal(byId[ids.schedule1].start_time, "10:00");
    assert.equal(byId[ids.schedule1].position, 2);
    assert.equal(byId[ids.schedule2].start_time, "09:00");
    assert.equal(byId[ids.schedule2].position, 1);
  });

  const mediaPath = `${ownerId}/${ids.storageMedia}`;
  const eventPath = `events/${ids.event}/${ids.storageEventFile}`;
  const backupPath = `${ownerId}/cloud-backups/${ids.backupId}/manifest.json`;
  await check("owner can use private Media Center, Event Files and backup object paths", async () => {
    for (const [path, bytes, type] of [
      [mediaPath, "media-test", "application/octet-stream"],
      [eventPath, "event-file-test", "application/octet-stream"],
      [backupPath, JSON.stringify({ format: "eventops-staging-check", id: runId }), "application/json"],
    ]) {
      const { error } = await owner.storage.from("eventops-media").upload(path, new Blob([bytes]), { upsert: false, contentType: type });
      if (error) throw new Error(`Upload to a test path failed: ${error.message}`);
      uploadedOwnerPaths.push(path);
    }
    const listed = noError("List test cloud backup folder", await owner.storage.from("eventops-media").list(`${ownerId}/cloud-backups`, { limit: 100 }));
    assert(listed.some((entry) => entry.name === ids.backupId), "owner cannot list the temporary backup folder");
    const downloaded = noError("Download test cloud backup manifest", await owner.storage.from("eventops-media").download(backupPath));
    assert.equal(await downloaded.text(), JSON.stringify({ format: "eventops-staging-check", id: runId }));
  });

  await check("second account cannot read the first user's event, rows or private objects", async () => {
    for (const [table, column, value] of [
      ["events", "id", ids.event], ["tasks", "id", ids.task], ["event_files", "id", ids.eventFile],
    ]) {
      const result = await other.from(table).select(column).eq(column, value);
      noError(`Check RLS on ${table}`, result);
      assert.equal(result.data.length, 0, `second account can see first account's ${table} row`);
    }
    const { data: eventObject, error: eventError } = await other.storage.from("eventops-media").download(eventPath);
    assert(!eventObject || eventError, "second account downloaded the private Event File object");
    const { data: backupObject, error: backupError } = await other.storage.from("eventops-media").download(backupPath);
    assert(!backupObject || backupError, "second account downloaded the private cloud backup manifest");
    const foreignListing = noError("List first user's backup prefix as second user", await other.storage.from("eventops-media").list(`${ownerId}/cloud-backups`, { limit: 100 }));
    assert(!foreignListing.some((entry) => entry.name === ids.backupId), "second account can list the first user's backup folder");
  });

  const otherBackupPath = `${otherId}/cloud-backups/${ids.backupId}/manifest.json`;
  await check("second account can write only to its own private backup prefix", async () => {
    const { error } = await other.storage.from("eventops-media").upload(otherBackupPath, new Blob(["second-user-test"]), { upsert: false, contentType: "application/json" });
    if (error) throw new Error(`Second user could not write its own backup prefix: ${error.message}`);
    uploadedOtherPaths.push(otherBackupPath);
    const listed = noError("List second user's own cloud backup folder", await other.storage.from("eventops-media").list(`${otherId}/cloud-backups`, { limit: 100 }));
    assert(listed.some((entry) => entry.name === ids.backupId));
  });

  console.log(`\nAll ${checks.length} staging checks passed. Temporary test data will now be removed.`);
} catch (error) {
  console.error(`\nSTAGING CHECK FAILED: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  if (uploadedOwnerPaths.length) {
    const { error } = await owner.storage.from("eventops-media").remove(uploadedOwnerPaths);
    if (error) { cleanupFailures++; console.error(`CLEANUP WARNING: owner storage objects could not all be removed (${error.message}).`); }
  }
  if (uploadedOtherPaths.length) {
    const { error } = await other.storage.from("eventops-media").remove(uploadedOtherPaths);
    if (error) { cleanupFailures++; console.error(`CLEANUP WARNING: second-user storage object could not be removed (${error.message}).`); }
  }
  if (created.has("event_records")) {
    const deletes = [
      ["event_files", "id", ids.eventFile],
      ["event_file_folders", "id", ids.folder], ["event_schedule", "id", ids.schedule1],
      ["event_schedule", "id", ids.schedule2], ["tasks", "id", ids.task], ["team_departments", "id", ids.department],
      ["event_crew", "event_id", ids.event], ["event_crew_roles", "event_id", ids.event],
      ["events", "id", ids.event], ["team_members", "id", ids.member], ["cues", "id", ids.cue1],
      ["cues", "id", ids.cue2], ["media_assets", "id", ids.media], ["zones", "id", ids.zone],
      ["incidents", "id", ids.incident], ["displays", "id", ids.display],
    ];
    for (const [table, column, value] of deletes) {
      const { error } = await owner.from(table).delete().eq(column, value);
      if (error) { cleanupFailures++; console.error(`CLEANUP WARNING: temporary ${table} row could not be removed.`); }
    }
  } else if (created.has("events")) {
    const { error } = await owner.from("events").delete().eq("id", ids.event);
    if (error) { cleanupFailures++; console.error("CLEANUP WARNING: temporary staging event could not be removed."); }
  }
  await owner.auth.signOut().catch(() => undefined);
  await other.auth.signOut().catch(() => undefined);
  if (cleanupFailures === 0) console.log("PASS temporary staging records and files cleaned up");
}

if (checks.length !== 7 || cleanupFailures > 0) process.exitCode = 1;
