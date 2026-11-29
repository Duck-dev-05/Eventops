import type { CueItem, ScheduleItem } from "../data";

export function planCueAdvance(cues: CueItem[]) {
  const currentIndex = cues.findIndex((cue) => cue.status === "next");
  if (currentIndex < 0) return null;
  const currentCue = cues[currentIndex];
  const nextCue = cues.slice(currentIndex + 1).find((cue) => cue.status === "queued");
  const advancedCues = cues.map((cue) =>
    cue.id === currentCue.id
      ? { ...cue, status: "done" as const }
      : nextCue && cue.id === nextCue.id
        ? { ...cue, status: "next" as const }
        : cue,
  );
  return { currentCue, nextCue, cues: advancedCues };
}

export function isValidZoneCount(checkedIn: number, capacity: number): boolean {
  return Number.isSafeInteger(checkedIn)
    && Number.isSafeInteger(capacity)
    && checkedIn >= 0
    && capacity >= 0
    && (capacity === 0 || checkedIn <= capacity);
}

export function swappedScheduleItems(items: ScheduleItem[], eventId: string, first: ScheduleItem, second: ScheduleItem): ScheduleItem[] | null {
  if (first.id === second.id || first.eventId !== eventId || second.eventId !== eventId) return null;
  const hasFirst = items.some((item) => item.id === first.id && item.eventId === eventId);
  const hasSecond = items.some((item) => item.id === second.id && item.eventId === eventId);
  if (!hasFirst || !hasSecond) return null;
  // Apply the values captured for this operation, rather than swapping the latest state again.
  // This is idempotent if a cloud realtime refresh arrives before the save promise resolves.
  return items.map((item) => {
    if (item.id === first.id) return { ...item, startTime: second.startTime, position: second.position };
    if (item.id === second.id) return { ...item, startTime: first.startTime, position: first.position };
    return item;
  });
}
