import test from "node:test";
import assert from "node:assert/strict";
import { isValidZoneCount, planCueAdvance, swappedScheduleItems } from "./operations.ts";

const cues = [
  { id: "done", cue: "Q0", segment: "Intro", duration: "1:00", status: "done", owner: "" },
  { id: "current", cue: "Q1", segment: "Welcome", duration: "2:00", status: "next", owner: "" },
  { id: "queued", cue: "Q2", segment: "Video", duration: "3:00", status: "queued", owner: "" },
  { id: "later", cue: "Q3", segment: "Panel", duration: "5:00", status: "queued", owner: "" },
];

test("cue advancement completes the active cue and promotes the next queued cue", () => {
  const result = planCueAdvance(cues);
  assert.equal(result.currentCue.id, "current");
  assert.equal(result.nextCue.id, "queued");
  assert.deepEqual(result.cues.map(({ id, status }) => [id, status]), [
    ["done", "done"],
    ["current", "done"],
    ["queued", "next"],
    ["later", "queued"],
  ]);
  assert.equal(cues[1].status, "next", "planning must not mutate the source list");
});

test("cue advancement handles the final cue and missing standby", () => {
  const finalCue = planCueAdvance([{ ...cues[1], id: "final" }]);
  assert.equal(finalCue.nextCue, undefined);
  assert.equal(finalCue.cues[0].status, "done");
  assert.equal(planCueAdvance(cues.filter((cue) => cue.status !== "next")), null);
});

const schedule = [
  { id: "first", eventId: "event-a", name: "Opening", startTime: "09:00", duration: 15, position: 0 },
  { id: "middle", eventId: "event-a", name: "Welcome", startTime: "09:15", duration: 10, position: 1 },
  { id: "other", eventId: "event-b", name: "Other event", startTime: "10:00", duration: 10, position: 0 },
];

test("schedule swap exchanges timing and position only for the selected event items", () => {
  const result = swappedScheduleItems(schedule, "event-a", schedule[0], schedule[1]);
  assert.deepEqual(result.map(({ id, startTime, position }) => [id, startTime, position]), [
    ["first", "09:15", 1],
    ["middle", "09:00", 0],
    ["other", "10:00", 0],
  ]);
  assert.equal(schedule[0].startTime, "09:00", "swapping must not mutate the source list");
});

test("schedule swap rejects same item, stale items and cross-event items", () => {
  assert.equal(swappedScheduleItems(schedule, "event-a", schedule[0], schedule[0]), null);
  assert.equal(swappedScheduleItems(schedule, "event-a", schedule[0], schedule[2]), null);
  assert.equal(swappedScheduleItems(schedule, "event-a", schedule[0], { ...schedule[1], id: "stale" }), null);
});

test("manual zone counts reject negative, fractional, unsafe and over-capacity values", () => {
  assert.equal(isValidZoneCount(25, 100), true);
  assert.equal(isValidZoneCount(25, 0), true, "zero capacity means untracked capacity");
  assert.equal(isValidZoneCount(101, 100), false);
  assert.equal(isValidZoneCount(-1, 100), false);
  assert.equal(isValidZoneCount(1.5, 100), false);
  assert.equal(isValidZoneCount(Number.MAX_SAFE_INTEGER + 1, 0), false);
});
