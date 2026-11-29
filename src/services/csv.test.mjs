import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeFilenameSegment, toCsv } from "./csv.ts";

test("filename sanitizer converts spaces and punctuation to safe separators", () => {
  assert.equal(sanitizeFilenameSegment("  Spring Gala: VIP/Guests!  "), "Spring-Gala-VIP-Guests");
});

test("filename sanitizer preserves non-Latin event names", () => {
  assert.equal(sanitizeFilenameSegment("Hội nghị mùa xuân"), "Hội-nghị-mùa-xuân");
  assert.equal(sanitizeFilenameSegment("東京イベント"), "東京イベント");
});

test("filename sanitizer handles empty, punctuation-only and long names", () => {
  assert.equal(sanitizeFilenameSegment("...///***"), "event");
  assert.equal(sanitizeFilenameSegment(""), "event");
  assert.equal(sanitizeFilenameSegment("a".repeat(150)).length, 100);
});

test("CSV export still quotes delimiters and line breaks", () => {
  assert.equal(toCsv(["Item", "Notes"], [["Opening", "He said, \"go\"\nnow"]]), 'Item,Notes\r\nOpening,"He said, ""go""\nnow"');
});
