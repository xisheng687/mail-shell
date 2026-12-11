import { nowIso } from './utils';

/**
 * Get local minutes since midnight (0..1439) for a UTC Date in the given IANA timezone.
 * Returns null if the timezone string is invalid.
 */
export function getLocalMinutesOfDay(date: Date, timeZone: string): number | null {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    const hourPart = parts.find((p) => p.type === 'hour')?.value;
    const minPart = parts.find((p) => p.type === 'minute')?.value;
    if (hourPart === undefined || minPart === undefined) return null;
    const hour = Number(hourPart) % 24;
    const minute = Number(minPart);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    return hour * 60 + minute;
  } catch {
    return null;
  }
}

/** Check whether `localMinutes` (0..1439) falls within `[start, end)`. */
export function isInQuietHours(localMinutes: number, start: number, end: number): boolean {
  if (start === end) return false;
  if (start > end) {
    // Overnight window, e.g. 22:00 (1320) -> 08:00 (480)
    return localMinutes >= start || localMinutes < end;
  }
  // Same-day window, e.g. 01:00 (60) -> 07:00 (420)
  return localMinutes >= start && localMinutes < end;
}

/**
 * Defer a scheduled ISO timestamp to the next `quietEnd` local time if it falls inside
 * the recipient's quiet hours window `[quietStart, quietEnd)`.
 */
export function deferIfQuietHours(
  runAtIso: string,
  timeZone: string | null | undefined,
  quietStart: number = 1320,
  quietEnd: number = 480
): { runAt: string; deferred: boolean } {
  const tz = timeZone?.trim();
  if (!tz || quietStart === quietEnd) {
    return { runAt: runAtIso, deferred: false };
  }

  const baseMs = Date.parse(runAtIso);
  if (Number.isNaN(baseMs)) {
    return { runAt: runAtIso, deferred: false };
  }

  const localMin = getLocalMinutesOfDay(new Date(baseMs), tz);
  if (localMin === null || !isInQuietHours(localMin, quietStart, quietEnd)) {
    return { runAt: runAtIso, deferred: false };
  }

  // Minutes until quietEnd
  const deltaMinutes =
    localMin < quietEnd ? quietEnd - localMin : 1440 - localMin + quietEnd;
  let candidateMs = baseMs + deltaMinutes * 60_000;

  // Fine-tune for DST transitions (at most +/- 60 min shift)
  const checkMin = getLocalMinutesOfDay(new Date(candidateMs), tz);
  if (checkMin !== null && checkMin !== quietEnd) {
    let diff = quietEnd - checkMin;
    if (diff > 720) diff -= 1440;
    if (diff < -720) diff += 1440;
    candidateMs += diff * 60_000;
  }

  return {
    runAt: nowIso(new Date(candidateMs)),
    deferred: true,
  };
}
