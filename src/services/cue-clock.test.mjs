import test from "node:test";
import assert from "node:assert/strict";
import { elapsedCueSeconds, parseCueClock, serializeCueClock } from "./cue-clock.ts";

test("cue clock record round-trips and elapsed time survives reload calculations", () => {
  const record = { cueId: "cue-2", startedAt: 1_000 };
  assert.deepEqual(parseCueClock(serializeCueClock(record)), record);
  assert.equal(elapsedCueSeconds(record.startedAt, 61_999), 60);
});

test("cue clock parsing rejects malformed, unsafe and incomplete values", () => {
  for (const value of [null, "", "{", "null", "{}", JSON.stringify({ cueId: "", startedAt: 1 }), JSON.stringify({ cueId: "cue-1", startedAt: -1 }), JSON.stringify({ cueId: "cue-1", startedAt: 1.5 }), JSON.stringify({ cueId: "cue-1", startedAt: Number.MAX_SAFE_INTEGER + 1 })]) {
    assert.equal(parseCueClock(value), null);
  }
});

test("elapsed cue clock never returns a negative duration", () => {
  assert.equal(elapsedCueSeconds(5_000, 1_000), 0);
});
