import test from "node:test";
import assert from "node:assert/strict";
import { remapCloudBackupRows } from "./cloud-backup-restore.ts";

function fixture() {
  const tables = Object.fromEntries([
    "events", "tasks", "team_members", "team_departments", "team_roles", "event_crew", "event_crew_roles", "activity", "event_schedule", "cues", "media_assets", "zones", "incidents", "displays", "event_files", "event_file_folders",
  ].map((name) => [name, []]));
  tables.events = [{ id: "e1", name: "Show", status: "live", owner_id: "old-user" }];
  tables.team_members = [{ id: "m1", name: "Crew", created_by: "old-user" }];
  tables.team_departments = [{ id: "d1", event_id: "e1", coordinator_id: "m1" }];
  tables.team_roles = [{ id: "r1", event_id: "e1" }];
  tables.event_crew = [{ event_id: "e1", member_id: "m1", department_id: "d1" }];
  tables.event_crew_roles = [{ event_id: "e1", member_id: "m1", role_id: "r1" }];
  tables.tasks = [{ id: "t1", event_id: "e1", member_id: "m1", department_id: "d1" }];
  tables.event_schedule = [{ id: "s1", event_id: "e1", member_id: "m1", department_id: "d1" }];
  tables.activity = [{ id: "a1", event_id: "e1" }];
  tables.media_assets = [{ id: "asset1", event_name: "Show" }];
  tables.cues = [{ id: "c1", media_asset_id: "asset1", owner_id: "old-user", status: "next" }];
  tables.zones = [{ id: "z1", owner_id: "old-user", checked_in: 18, status: "open" }];
  tables.incidents = [{ id: "i1", event_id: "e1", assigned_to: "m1", owner_id: "old-user", status: "open", history: [{ actor: "Crew", action: "reported incident" }] }];
  tables.displays = [{ id: "display1", owner_id: "old-user", connection: "connected", adjustable: true }];
  tables.event_file_folders = [{ id: "folder1", event_id: "e1", name: "Plans" }];
  tables.event_files = [{ id: "file1", event_id: "e1", folder: "folder1", name: "run.pdf" }];
  return {
    summary: { id: "backup1", createdAt: "2026-01-01T00:00:00Z", appVersion: "0.1.2", totalBytes: 10, records: 15, eventCount: 1, mediaFiles: 1, eventFiles: 1, parts: 1 },
    tables,
    media: [{ id: "asset1", blob: new Blob(["media"]) }],
    eventFiles: [{ id: "file1", eventId: "e1", name: "run.pdf", type: "application/pdf", size: 4, uploadedAt: "2026-01-01T00:00:00Z", uploader: "Crew", folder: "folder1", blob: new Blob(["file"]) }],
    eventFolders: tables.event_file_folders,
  };
}

test("cloud restore remaps IDs and references into owned draft event copies", () => {
  const source = fixture();
  const restored = remapCloudBackupRows(source, "new-user");
  const row = (table, index = 0) => restored.rows[table][index];
  assert.notEqual(row("events").id, "e1");
  assert.equal(row("events").status, "draft");
  assert.equal(row("events").owner_id, "new-user");
  assert.equal(row("team_members").created_by, "new-user");
  assert.equal(row("team_departments").event_id, row("events").id);
  assert.equal(row("team_departments").coordinator_id, row("team_members").id);
  assert.equal(row("event_crew").event_id, row("events").id);
  assert.equal(row("event_crew").member_id, row("team_members").id);
  assert.equal(row("event_crew_roles").role_id, row("team_roles").id);
  assert.equal(row("tasks").department_id, row("team_departments").id);
  assert.equal(row("event_schedule").event_id, row("events").id);
  assert.equal(row("activity").event_id, row("events").id);
  assert.equal(row("cues").media_asset_id, row("media_assets").id);
  assert.equal(row("cues").status, "queued");
  assert.equal(row("zones").checked_in, 0);
  assert.equal(row("zones").status, "closed");
  assert.equal(row("incidents").status, "resolved");
  assert.equal(row("incidents").event_id, row("events").id);
  assert.equal(row("incidents").assigned_to, row("team_members").id);
  assert.equal(row("incidents").resolved_at, null);
  assert.equal(row("displays").connection, "disconnected");
  assert.equal(row("displays").adjustable, false);
  assert.equal(row("event_file_folders").event_id, row("events").id);
  assert.equal(row("event_files").event_id, row("events").id);
  assert.equal(row("event_files").folder, row("event_file_folders").id);
  assert.equal(restored.media[0].id, row("media_assets").id);
  assert.equal(restored.eventFiles[0].id, row("event_files").id);
  assert.equal(restored.eventFiles[0].eventId, row("events").id);
});

test("cloud restore rejects broken required references instead of inserting partial copies", () => {
  const source = fixture();
  source.tables.event_crew[0].member_id = "missing-member";
  assert.throws(() => remapCloudBackupRows(source, "new-user"), /unresolved team_members reference/);
});

test("cloud restore rejects duplicate source IDs", () => {
  const source = fixture();
  source.tables.tasks.push({ id: "t1", event_id: "e1" });
  assert.throws(() => remapCloudBackupRows(source, "new-user"), /duplicate tasks IDs/);
});

test("cloud restore gives separate copies fresh IDs and never carries event memberships", () => {
  const first = remapCloudBackupRows(fixture(), "new-user");
  const second = remapCloudBackupRows(fixture(), "new-user");
  assert.notEqual(first.rows.events[0].id, second.rows.events[0].id);
  assert.equal(Object.hasOwn(first.rows, "event_members"), false);
  assert.equal(Object.hasOwn(first.rows, "team_invitations"), false);
});
