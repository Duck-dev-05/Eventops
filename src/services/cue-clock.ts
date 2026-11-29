export interface CueClockRecord {
  cueId: string;
  startedAt: number;
}

export const CUE_CLOCK_STORAGE_KEY = "eventops.cue-clock.v1";

export function parseCueClock(value: string | null): CueClockRecord | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Partial<CueClockRecord>;
    if (typeof record.cueId !== "string" || !record.cueId.trim()) return null;
    if (typeof record.startedAt !== "number" || !Number.isSafeInteger(record.startedAt) || record.startedAt < 0) return null;
    return { cueId: record.cueId, startedAt: record.startedAt };
  } catch {
    return null;
  }
}

export function serializeCueClock(record: CueClockRecord): string {
  return JSON.stringify(record);
}

export function elapsedCueSeconds(startedAt: number, now: number): number {
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}
