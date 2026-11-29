import type { EventRow } from "@/lib/db/schema";
import { isValidTimeZone } from "@/lib/events/format";
import type { EventInput } from "@/lib/events/repository";
import {
  deriveEventTimes,
  parseSessions,
  type SessionInput,
} from "@/lib/events/sessions";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FORMATS: EventRow["format"][] = ["online", "in_person", "hybrid"];
const STATUSES: EventRow["status"][] = ["draft", "published", "cancelled"];
const MODES: EventRow["registrationMode"][] = ["pull", "external", "none"];

export type EventFormResult =
  | { ok: true; input: EventInput; sessions: SessionInput[] }
  | { ok: false; error: string; field: string };

function read(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** Validates the admin event form. Session times are wall-clock in the chosen zone. */
export function parseEventForm(formData: FormData): EventFormResult {
  const fail = (error: string, field: string) => ({ ok: false as const, error, field });

  const title = read(formData, "title");
  const slug = read(formData, "slug").toLowerCase();
  const summary = read(formData, "summary");
  const description = read(formData, "description");
  const timezone = read(formData, "timezone") || "UTC";
  const format = read(formData, "format") as EventRow["format"];
  const status = read(formData, "status") as EventRow["status"];
  const location = read(formData, "location");
  const joinUrl = read(formData, "joinUrl");
  const capacityRaw = read(formData, "capacity");
  const registrationMode = (read(formData, "registrationMode") ||
    "pull") as EventRow["registrationMode"];
  const externalRegistrationUrl = read(formData, "externalRegistrationUrl");

  if (!title || title.length > 140)
    return fail("Enter a title (max 140 characters).", "title");
  if (!SLUG_RE.test(slug) || slug.length > 80) {
    return fail(
      "Slug: lowercase letters, numbers and single hyphens (max 80).",
      "slug",
    );
  }
  if (!summary || summary.length > 280) {
    return fail("Enter a one-line summary (max 280 characters).", "summary");
  }
  if (description.length > 10000)
    return fail("Description is too long.", "description");
  if (!isValidTimeZone(timezone)) {
    return fail("Use an IANA time zone such as Africa/Lagos.", "timezone");
  }

  const parsedSessions = parseSessions(read(formData, "sessions"), timezone);
  if (!parsedSessions.ok) return fail(parsedSessions.error, "sessions");
  if (!MODES.includes(registrationMode))
    return fail("Choose how people register.", "registrationMode");
  if (registrationMode === "external" && !/^https:\/\//.test(externalRegistrationUrl)) {
    return fail(
      "Add the external registration link (https://…).",
      "externalRegistrationUrl",
    );
  }
  if (registrationMode === "external" && !isHttpUrl(externalRegistrationUrl)) {
    return fail(
      "The external registration link isn't a valid URL.",
      "externalRegistrationUrl",
    );
  }
  const usesPull = registrationMode === "pull";
  // Late registration, capacity and the open/closed switch only apply to Pull's form.
  const allowLateRegistration =
    usesPull && formData.get("allowLateRegistration") === "on";

  if (!FORMATS.includes(format)) return fail("Choose a format.", "format");
  if (!STATUSES.includes(status)) return fail("Choose a status.", "status");
  if (format !== "online" && !location) {
    return fail("In-person and hybrid events need a location.", "location");
  }
  if (joinUrl && !isHttpUrl(joinUrl))
    return fail("Join link must be a URL.", "joinUrl");

  let capacity: number | null = null;
  if (usesPull && capacityRaw) {
    capacity = Number(capacityRaw);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100000) {
      return fail(
        "Capacity must be a whole number, or blank for unlimited.",
        "capacity",
      );
    }
  }

  // In-person events never carry join links, at event or session level.
  const sessions = parsedSessions.sessions.map((session) =>
    format === "in_person" ? { ...session, joinUrl: null } : session,
  );

  return {
    ok: true,
    sessions,
    input: {
      title,
      slug,
      summary,
      description,
      ...deriveEventTimes(sessions, allowLateRegistration),
      allowLateRegistration,
      timezone,
      format,
      status,
      location: location || null,
      joinUrl: format === "in_person" ? null : joinUrl || null,
      capacity,
      registrationOpen: usesPull ? formData.get("registrationOpen") === "on" : true,
      registrationMode,
      externalRegistrationUrl:
        registrationMode === "external" ? externalRegistrationUrl : null,
    },
  };
}
