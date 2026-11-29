import type { EventSessionRow } from "@/lib/db/schema";
import { isValidTimeZone } from "@/lib/events/format";
import { zonedLocalToUtcIso } from "@/lib/events/timezone";

export const MAX_SESSIONS = 50;

/** A session ready to save (times in UTC). `id` is set for existing rows. */
export type SessionInput = {
  id?: string;
  title: string | null;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  joinUrl: string | null;
};

/** What the admin form posts (as JSON): wall-clock times in the event zone. */
export type SessionDraft = {
  id?: string;
  title?: string;
  start?: string;
  end?: string;
  location?: string;
  joinUrl?: string;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export type ParseSessionsResult =
  { ok: true; sessions: SessionInput[] } | { ok: false; error: string };

/** Validates the session list from the admin form and sorts it by start. */
export function parseSessions(raw: string, timeZone: string): ParseSessionsResult {
  if (!isValidTimeZone(timeZone)) return { ok: false, error: "Invalid time zone." };

  let drafts: unknown;
  try {
    drafts = JSON.parse(raw || "[]");
  } catch {
    return { ok: false, error: "Sessions couldn't be read. Reload and try again." };
  }
  if (!Array.isArray(drafts) || drafts.length === 0) {
    return { ok: false, error: "Add at least one session." };
  }
  if (drafts.length > MAX_SESSIONS) {
    return { ok: false, error: `An event can have at most ${MAX_SESSIONS} sessions.` };
  }

  const sessions: SessionInput[] = [];
  for (const [index, value] of drafts.entries()) {
    const draft = (value ?? {}) as SessionDraft;
    const label = `Session ${index + 1}`;
    const title = String(draft.title ?? "").trim();
    const location = String(draft.location ?? "").trim();
    const joinUrl = String(draft.joinUrl ?? "").trim();

    const startsAt = zonedLocalToUtcIso(String(draft.start ?? ""), timeZone);
    if (!startsAt) return { ok: false, error: `${label}: set a start date and time.` };
    const endRaw = String(draft.end ?? "").trim();
    const endsAt = endRaw ? zonedLocalToUtcIso(endRaw, timeZone) : null;
    if (endRaw && !endsAt)
      return { ok: false, error: `${label}: end time is invalid.` };
    if (endsAt && endsAt <= startsAt) {
      return { ok: false, error: `${label}: must end after it starts.` };
    }
    if (title.length > 140) return { ok: false, error: `${label}: title is too long.` };
    if (location.length > 200)
      return { ok: false, error: `${label}: location is too long.` };
    if (joinUrl && !isHttpUrl(joinUrl)) {
      return { ok: false, error: `${label}: join link must be a URL.` };
    }

    sessions.push({
      ...(draft.id && UUID_RE.test(draft.id) ? { id: draft.id } : {}),
      title: title || null,
      startsAt,
      endsAt,
      location: location || null,
      joinUrl: joinUrl || null,
    });
  }

  sessions.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return { ok: true, sessions };
}

/**
 * Event-level times derived from its sessions: the event starts with the
 * first session and ends with the last one; registration closes when the
 * first session starts, or the last one if late registration is allowed.
 */
export function deriveEventTimes(
  sessions: Pick<SessionInput, "startsAt" | "endsAt">[],
  allowLateRegistration: boolean,
): { startsAt: string; endsAt: string | null; registrationClosesAt: string } {
  const starts = sessions.map((session) => session.startsAt).sort();
  const ends = sessions.map((session) => session.endsAt ?? session.startsAt).sort();
  const startsAt = starts[0];
  const lastEnd = ends[ends.length - 1];
  return {
    startsAt,
    endsAt: sessions.length > 1 || sessions[0].endsAt ? lastEnd : null,
    registrationClosesAt: allowLateRegistration ? starts[starts.length - 1] : startsAt,
  };
}

type ScheduleSession = Pick<
  EventSessionRow,
  "id" | "title" | "startsAt" | "endsAt" | "location"
>;

/** Sessions grouped by calendar day in the event's time zone. */
export function groupSessionsByDay<T extends ScheduleSession>(
  sessions: T[],
  timeZone: string,
): { day: string; sessions: T[] }[] {
  const groups: { day: string; sessions: T[] }[] = [];
  for (const session of [...sessions].sort((a, b) =>
    a.startsAt.localeCompare(b.startsAt),
  )) {
    const day = new Date(session.startsAt).toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone,
    });
    const last = groups[groups.length - 1];
    if (last?.day === day) last.sessions.push(session);
    else groups.push({ day, sessions: [session] });
  }
  return groups;
}

/** "5:00 PM – 7:00 PM GMT+1" (or just the start when there's no end). */
export function formatSessionTimeRange(
  session: Pick<EventSessionRow, "startsAt" | "endsAt">,
  timeZone: string,
): string {
  const time = (iso: string, withZone: boolean) =>
    new Date(iso).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone,
      ...(withZone ? { timeZoneName: "short" as const } : {}),
    });
  return session.endsAt
    ? `${time(session.startsAt, false)} – ${time(session.endsAt, true)}`
    : time(session.startsAt, true);
}

/** "Thu, Dec 10, 2026 · 5:00 PM – 7:00 PM GMT+1". */
export function formatSessionWhen(
  session: Pick<EventSessionRow, "startsAt" | "endsAt">,
  timeZone: string,
): string {
  const day = new Date(session.startsAt).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone,
  });
  return `${day} · ${formatSessionTimeRange(session, timeZone)}`;
}
