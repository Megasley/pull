import type { EventRow, EventSessionRow } from "@/lib/db/schema";

type IcsEvent = Pick<EventRow, "title" | "summary" | "location" | "slug">;
type IcsSession = Pick<
  EventSessionRow,
  "id" | "title" | "startsAt" | "endsAt" | "location" | "joinUrl"
>;

/** RFC 5545 text escaping. */
function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Folds a content line at 75 octets, continuation lines start with a space. */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const charSize = new TextEncoder().encode(char).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation has a leading space
    if (size + charSize > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += charSize;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

function utcStamp(iso: string): string {
  return new Date(iso)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** One hour by default when a session has no end time. */
function sessionEnd(session: IcsSession): string {
  return (
    session.endsAt ??
    new Date(new Date(session.startsAt).getTime() + 3600_000).toISOString()
  );
}

/**
 * Calendar file with one VEVENT per session. Join links are included only
 * when `includeJoinLinks` is set — i.e. in the registrant's confirmation email,
 * never in the public download.
 */
export function buildEventIcs(
  event: IcsEvent & { joinUrl?: string | null },
  sessions: IcsSession[],
  options: { eventUrl: string; includeJoinLinks: boolean; now?: Date },
): string {
  const stamp = utcStamp((options.now ?? new Date()).toISOString());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Pull//Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  sessions.forEach((session, index) => {
    const joinUrl = options.includeJoinLinks
      ? (session.joinUrl ?? event.joinUrl ?? null)
      : null;
    const location = session.location ?? event.location ?? joinUrl;
    const summary =
      sessions.length > 1
        ? `${event.title}: ${session.title ?? `Session ${index + 1}`}`
        : event.title;
    const description = [
      event.summary,
      joinUrl ? `Join: ${joinUrl}` : null,
      `Details: ${options.eventUrl}`,
    ]
      .filter(Boolean)
      .join("\n");

    lines.push(
      "BEGIN:VEVENT",
      `UID:${session.id}@pullos.dev`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${utcStamp(session.startsAt)}`,
      `DTEND:${utcStamp(sessionEnd(session))}`,
      `SUMMARY:${escapeText(summary)}`,
      `DESCRIPTION:${escapeText(description)}`,
      ...(location ? [`LOCATION:${escapeText(location)}`] : []),
      `URL:${options.eventUrl}`,
      "END:VEVENT",
    );
  });

  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
