/** Offset of `timeZone` from UTC at `instant`, in milliseconds. */
function zoneOffsetMs(timeZone: string, instant: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - Math.floor(instant / 1000) * 1000;
}

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * "2026-12-04T17:00" as wall-clock time in `timeZone` → ISO UTC string.
 * Returns null for malformed input. DST-safe: the offset is re-checked at the
 * resulting instant.
 */
export function zonedLocalToUtcIso(local: string, timeZone: string): string | null {
  const match = LOCAL_RE.exec(local);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const wallAsUtc = Date.UTC(y, mo - 1, d, h, mi);
  const first = wallAsUtc - zoneOffsetMs(timeZone, wallAsUtc);
  const second = wallAsUtc - zoneOffsetMs(timeZone, first);
  // Prefer the candidate that reads back as the same wall time. Neither does
  // only inside a spring-forward gap (e.g. 02:30 that day doesn't exist):
  // take the later instant, i.e. shift forward like most calendars do.
  const roundTrips = [first, second].find(
    (instant) =>
      utcIsoToZonedLocal(new Date(instant).toISOString(), timeZone) === local,
  );
  return new Date(roundTrips ?? Math.max(first, second)).toISOString();
}

/** ISO UTC → "YYYY-MM-DDTHH:mm" wall-clock in `timeZone`, for datetime-local inputs. */
export function utcIsoToZonedLocal(iso: string, timeZone: string): string {
  const instant = new Date(iso).getTime();
  const wall = new Date(instant + zoneOffsetMs(timeZone, instant));
  return wall.toISOString().slice(0, 16);
}
