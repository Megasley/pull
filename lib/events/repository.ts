import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  notInArray,
  or,
  sql,
} from "drizzle-orm";

import { getDb } from "@/lib/db";
import { isDatabaseConfigured } from "@/lib/db/env";
import {
  eventRegistrations,
  events,
  eventSessions,
  type EventRegistrationRow,
  type EventRow,
  type EventSessionRow,
} from "@/lib/db/schema";
import {
  registrationAvailability,
  shouldRequestNewsletter,
  type RegistrationAvailability,
} from "@/lib/events/availability";
import {
  EVENT_CONSENT_SOURCE,
  EVENT_CONSENT_TEXT,
  NEWSLETTER_CONSENT_TEXT,
} from "@/lib/events/consent";
import type { SessionInput } from "@/lib/events/sessions";

export type EventWithCount = EventRow & {
  registeredCount: number;
  sessionCount: number;
};
export type EventWithSessions = EventWithCount & { sessions: EventSessionRow[] };

// Correlated subqueries: drizzle renders a bare column as just "id", which
// inside the subquery would bind to the inner table's own id. Qualify it.
const outerEventId = sql`${sql.identifier("events")}.${sql.identifier("id")}`;

const registeredCount = sql<number>`(
  select count(*)::int from ${eventRegistrations}
  where ${eventRegistrations.eventId} = ${outerEventId}
    and ${eventRegistrations.status} = 'registered'
)`;

const sessionCount = sql<number>`(
  select count(*)::int from ${eventSessions}
  where ${eventSessions.eventId} = ${outerEventId}
)`;

const withCounts = { event: events, registeredCount, sessionCount };

function flatten(row: {
  event: EventRow;
  registeredCount: number;
  sessionCount: number;
}): EventWithCount {
  return {
    ...row.event,
    registeredCount: row.registeredCount,
    sessionCount: row.sessionCount,
  };
}

export async function listSessionsForEvent(
  eventId: string,
): Promise<EventSessionRow[]> {
  return getDb()
    .select()
    .from(eventSessions)
    .where(eq(eventSessions.eventId, eventId))
    .orderBy(asc(eventSessions.startsAt));
}

/** Published and cancelled events (cancelled stay visible so links don't 404). */
export async function listPublicEvents(): Promise<EventWithCount[]> {
  if (!isDatabaseConfigured()) return [];
  const rows = await getDb()
    .select(withCounts)
    .from(events)
    .where(inArray(events.status, ["published", "cancelled"]))
    .orderBy(asc(events.startsAt));
  return rows.map(flatten);
}

export async function getPublicEventBySlug(
  slug: string,
): Promise<EventWithSessions | null> {
  if (!isDatabaseConfigured()) return null;
  const [row] = await getDb()
    .select(withCounts)
    .from(events)
    .where(
      and(eq(events.slug, slug), inArray(events.status, ["published", "cancelled"])),
    )
    .limit(1);
  if (!row) return null;
  return { ...flatten(row), sessions: await listSessionsForEvent(row.event.id) };
}

// ---------------------------------------------------------------------------
// Registration

export type RegisterInput = {
  slug: string;
  fullName: string;
  email: string;
  newsletterConsent: boolean;
  userId: string | null;
};

export type RegisterOutcome =
  | {
      ok: true;
      registrationId: string;
      event: EventRow;
      /** False when this email was already registered for the event. */
      created: boolean;
      /** True when this submission newly asked for the newsletter. */
      newsletterRequested: boolean;
    }
  | { ok: false; reason: "not_found" | Exclude<RegistrationAvailability, "open"> };

/**
 * Registers (or re-confirms) an email for an event. The event row is locked
 * for the capacity check so two last-seat registrations can't both succeed.
 * An existing registration is never duplicated. Newsletter consent is only
 * ever added by an explicit tick, never removed here — opting out happens
 * through Zoho's unsubscribe link, and a later tick asks Zoho again (which
 * makes the person confirm by email).
 */
export async function registerForEvent(input: RegisterInput): Promise<RegisterOutcome> {
  const db = getDb();
  const now = new Date().toISOString();
  const email = input.email.toLowerCase();

  return db.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(events)
      .where(eq(events.slug, input.slug))
      .for("update")
      .limit(1);
    if (!event) return { ok: false as const, reason: "not_found" as const };
    // Only events using Pull's own form take registrations here.
    if (event.registrationMode !== "pull") {
      return { ok: false as const, reason: "closed" as const };
    }

    const [existing] = await tx
      .select()
      .from(eventRegistrations)
      .where(
        and(
          eq(eventRegistrations.eventId, event.id),
          eq(eventRegistrations.email, email),
        ),
      )
      .limit(1);

    const newsletterFields = {
      newsletterConsent: true,
      newsletterConsentAt: now,
      newsletterConsentText: NEWSLETTER_CONSENT_TEXT,
      zohoNewsletterStatus: "pending" as const,
    };

    const wantsNewsletter = shouldRequestNewsletter(
      existing ?? null,
      input.newsletterConsent,
    );

    if (existing && existing.status === "registered") {
      const newsletterRequested = wantsNewsletter;
      if (newsletterRequested) {
        await tx
          .update(eventRegistrations)
          .set({ ...newsletterFields, updatedAt: now })
          .where(eq(eventRegistrations.id, existing.id));
      }
      return {
        ok: true as const,
        registrationId: existing.id,
        event,
        created: false,
        newsletterRequested,
      };
    }

    const [{ value: taken }] = await tx
      .select({ value: count() })
      .from(eventRegistrations)
      .where(
        and(
          eq(eventRegistrations.eventId, event.id),
          eq(eventRegistrations.status, "registered"),
        ),
      );
    const availability = registrationAvailability(event, taken);
    if (availability !== "open") return { ok: false as const, reason: availability };

    const consent = {
      fullName: input.fullName,
      userId: input.userId,
      status: "registered" as const,
      eventConsentAt: now,
      eventConsentText: EVENT_CONSENT_TEXT,
      consentSource: EVENT_CONSENT_SOURCE,
      zohoContactStatus: "pending" as const,
      zohoSyncAttempts: 0,
      zohoLastError: null,
      updatedAt: now,
    };

    if (existing) {
      // A cancelled registration coming back: fresh event consent; newsletter
      // consent only if given again on this submission.
      await tx
        .update(eventRegistrations)
        .set({
          ...consent,
          ...(wantsNewsletter ? newsletterFields : {}),
        })
        .where(eq(eventRegistrations.id, existing.id));
      return {
        ok: true as const,
        registrationId: existing.id,
        event,
        created: true,
        newsletterRequested: wantsNewsletter,
      };
    }

    const [created] = await tx
      .insert(eventRegistrations)
      .values({
        ...consent,
        eventId: event.id,
        email,
        ...(input.newsletterConsent
          ? newsletterFields
          : { newsletterConsent: false, zohoNewsletterStatus: "skipped" as const }),
      })
      .returning({ id: eventRegistrations.id });

    return {
      ok: true as const,
      registrationId: created.id,
      event,
      created: true,
      newsletterRequested: input.newsletterConsent,
    };
  });
}

export async function markConfirmationEmailSent(registrationId: string): Promise<void> {
  await getDb()
    .update(eventRegistrations)
    .set({ confirmationEmailSentAt: new Date().toISOString() })
    .where(eq(eventRegistrations.id, registrationId));
}

// ---------------------------------------------------------------------------
// Zoho sync bookkeeping

const SYNCABLE = ["pending", "failed"] as const;
const LOCK_SECONDS = 120;
export const MAX_ZOHO_SYNC_ATTEMPTS = 8;

export type ClaimedRegistration = EventRegistrationRow & {
  eventTitle: string;
  eventSlug: string;
};

/**
 * Atomically claims a registration that still has a Zoho step to send, so a
 * cron run, an admin retry and the post-registration sync can't send the
 * same row twice at once. Returns null when there's nothing to do or another
 * run holds the claim.
 */
export async function claimRegistrationForSync(
  registrationId: string,
): Promise<ClaimedRegistration | null> {
  const db = getDb();
  const [claimed] = await db
    .update(eventRegistrations)
    .set({
      zohoLockedUntil: sql`now() + make_interval(secs => ${LOCK_SECONDS})`,
      zohoSyncAttempts: sql`${eventRegistrations.zohoSyncAttempts} + 1`,
      zohoLastAttemptAt: sql`now()`,
    })
    .where(
      and(
        eq(eventRegistrations.id, registrationId),
        eq(eventRegistrations.status, "registered"),
        or(
          inArray(eventRegistrations.zohoContactStatus, SYNCABLE),
          inArray(eventRegistrations.zohoNewsletterStatus, SYNCABLE),
        ),
        or(
          isNull(eventRegistrations.zohoLockedUntil),
          lt(eventRegistrations.zohoLockedUntil, sql`now()`),
        ),
      ),
    )
    .returning();
  if (!claimed) return null;

  const [event] = await db
    .select({ title: events.title, slug: events.slug })
    .from(events)
    .where(eq(events.id, claimed.eventId))
    .limit(1);
  return { ...claimed, eventTitle: event?.title ?? "", eventSlug: event?.slug ?? "" };
}

export async function recordSyncResult(
  registrationId: string,
  result: {
    zohoContactStatus: EventRegistrationRow["zohoContactStatus"];
    zohoNewsletterStatus: EventRegistrationRow["zohoNewsletterStatus"];
    error: string | null;
    newsletterRequestedAt?: string;
  },
): Promise<void> {
  const done =
    result.zohoContactStatus !== "failed" &&
    result.zohoContactStatus !== "pending" &&
    result.zohoNewsletterStatus !== "failed" &&
    result.zohoNewsletterStatus !== "pending";
  await getDb()
    .update(eventRegistrations)
    .set({
      zohoContactStatus: result.zohoContactStatus,
      zohoNewsletterStatus: result.zohoNewsletterStatus,
      zohoLastError: result.error,
      zohoLockedUntil: null,
      ...(done ? { zohoSyncedAt: new Date().toISOString() } : {}),
      ...(result.newsletterRequestedAt
        ? { newsletterRequestedAt: result.newsletterRequestedAt }
        : {}),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(eventRegistrations.id, registrationId));
}

/**
 * Registrations the retry cron should attempt: unsynced, unlocked, under the
 * attempt cap, and past an exponential backoff (2^attempts minutes).
 */
export async function listRegistrationIdsDueForSync(limit = 25): Promise<string[]> {
  if (!isDatabaseConfigured()) return [];
  const rows = await getDb()
    .select({ id: eventRegistrations.id })
    .from(eventRegistrations)
    .where(
      and(
        eq(eventRegistrations.status, "registered"),
        or(
          inArray(eventRegistrations.zohoContactStatus, SYNCABLE),
          inArray(eventRegistrations.zohoNewsletterStatus, SYNCABLE),
        ),
        lt(eventRegistrations.zohoSyncAttempts, MAX_ZOHO_SYNC_ATTEMPTS),
        or(
          isNull(eventRegistrations.zohoLockedUntil),
          lt(eventRegistrations.zohoLockedUntil, sql`now()`),
        ),
        or(
          isNull(eventRegistrations.zohoLastAttemptAt),
          lt(
            eventRegistrations.zohoLastAttemptAt,
            sql`now() - make_interval(mins => power(2, ${eventRegistrations.zohoSyncAttempts})::int)`,
          ),
        ),
      ),
    )
    .orderBy(asc(eventRegistrations.createdAt))
    .limit(limit);
  return rows.map((row) => row.id);
}

/** Lets an admin retry a row that hit the attempt cap. */
export async function resetSyncAttempts(registrationId: string): Promise<void> {
  await getDb()
    .update(eventRegistrations)
    .set({ zohoSyncAttempts: 0, zohoLockedUntil: null })
    .where(eq(eventRegistrations.id, registrationId));
}

// ---------------------------------------------------------------------------
// Admin

export async function listAllEvents(): Promise<EventWithCount[]> {
  if (!isDatabaseConfigured()) return [];
  const rows = await getDb()
    .select(withCounts)
    .from(events)
    .orderBy(desc(events.startsAt));
  return rows.map(flatten);
}

export async function getEventById(id: string): Promise<EventWithSessions | null> {
  if (!isDatabaseConfigured()) return null;
  const [row] = await getDb()
    .select(withCounts)
    .from(events)
    .where(eq(events.id, id))
    .limit(1);
  if (!row) return null;
  return { ...flatten(row), sessions: await listSessionsForEvent(id) };
}

export type EventInput = Pick<
  EventRow,
  | "slug"
  | "title"
  | "summary"
  | "description"
  | "startsAt"
  | "endsAt"
  | "timezone"
  | "format"
  | "location"
  | "joinUrl"
  | "capacity"
  | "registrationOpen"
  | "registrationMode"
  | "externalRegistrationUrl"
  | "allowLateRegistration"
  | "registrationClosesAt"
  | "status"
>;

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * Replaces an event's sessions with `sessions`: rows with a known id are
 * updated in place (ids stay stable), new ones inserted, missing ones deleted.
 */
async function saveSessions(tx: Tx, eventId: string, sessions: SessionInput[]) {
  const now = new Date().toISOString();
  const keepIds = sessions.flatMap((session) => (session.id ? [session.id] : []));
  await tx
    .delete(eventSessions)
    .where(
      keepIds.length > 0
        ? and(eq(eventSessions.eventId, eventId), notInArray(eventSessions.id, keepIds))
        : eq(eventSessions.eventId, eventId),
    );
  for (const { id, ...fields } of sessions) {
    if (id) {
      const updated = await tx
        .update(eventSessions)
        .set({ ...fields, updatedAt: now })
        .where(and(eq(eventSessions.id, id), eq(eventSessions.eventId, eventId)))
        .returning({ id: eventSessions.id });
      if (updated.length > 0) continue;
    }
    await tx.insert(eventSessions).values({ ...fields, eventId });
  }
}

export async function createEvent(
  input: EventInput,
  sessions: SessionInput[],
  createdByUserId: string,
): Promise<string> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .insert(events)
      .values({ ...input, createdByUserId })
      .returning({ id: events.id });
    // A new event has no sessions yet: drop any ids so all are inserted.
    await saveSessions(
      tx,
      row.id,
      sessions.map((session) => ({ ...session, id: undefined })),
    );
    return row.id;
  });
}

export async function updateEvent(
  id: string,
  input: EventInput,
  sessions: SessionInput[],
): Promise<void> {
  await getDb().transaction(async (tx) => {
    await tx
      .update(events)
      .set({ ...input, updatedAt: new Date().toISOString() })
      .where(eq(events.id, id));
    await saveSessions(tx, id, sessions);
  });
}

export async function isEventSlugTaken(
  slug: string,
  exceptId?: string,
): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: events.id })
    .from(events)
    .where(eq(events.slug, slug))
    .limit(1);
  return Boolean(row && row.id !== exceptId);
}

export async function listRegistrationsForEvent(
  eventId: string,
): Promise<EventRegistrationRow[]> {
  if (!isDatabaseConfigured()) return [];
  return getDb()
    .select()
    .from(eventRegistrations)
    .where(eq(eventRegistrations.eventId, eventId))
    .orderBy(desc(eventRegistrations.createdAt));
}

export async function countFailedSyncs(): Promise<number> {
  if (!isDatabaseConfigured()) return 0;
  const [row] = await getDb()
    .select({ value: count() })
    .from(eventRegistrations)
    .where(
      or(
        eq(eventRegistrations.zohoContactStatus, "failed"),
        eq(eventRegistrations.zohoNewsletterStatus, "failed"),
      ),
    );
  return row?.value ?? 0;
}
