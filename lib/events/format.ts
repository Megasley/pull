import type { EventRow } from "@/lib/db/schema";

export const EVENT_FORMAT_LABEL: Record<EventRow["format"], string> = {
  online: "Online",
  in_person: "In person",
  hybrid: "Hybrid",
};

/** "Thu, Dec 4, 2026 · 5:00 PM WAT", in the event's own time zone. */
export function formatEventDateTime(iso: string, timeZone: string): string {
  const date = new Date(iso);
  const safeZone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const day = date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: safeZone,
  });
  const time = date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: safeZone,
    timeZoneName: "short",
  });
  return `${day} · ${time}`;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Splits "Ada King Lovelace" into Zoho's First Name / Last Name. */
export function splitFullName(fullName: string): {
  firstName: string;
  lastName?: string;
} {
  const parts = fullName.trim().split(/\s+/);
  const [firstName, ...rest] = parts;
  return rest.length > 0 ? { firstName, lastName: rest.join(" ") } : { firstName };
}

export function eventPath(slug: string): string {
  return `/events/${slug}`;
}

/**
 * Card line: the start for single-session events, otherwise the date span and
 * session count, e.g. "Dec 10 – Dec 12, 2026 · 3 sessions".
 */
export function formatEventWhen(event: {
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  sessionCount: number;
}): string {
  if (event.sessionCount <= 1)
    return formatEventDateTime(event.startsAt, event.timezone);
  const zone = isValidTimeZone(event.timezone) ? event.timezone : "UTC";
  const day = (iso: string, withYear: boolean) =>
    new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(withYear ? { year: "numeric" as const } : {}),
      timeZone: zone,
    });
  const first = day(event.startsAt, false);
  const last = day(event.endsAt ?? event.startsAt, true);
  const span =
    first === day(event.endsAt ?? event.startsAt, false) ? last : `${first} – ${last}`;
  return `${span} · ${event.sessionCount} sessions`;
}
