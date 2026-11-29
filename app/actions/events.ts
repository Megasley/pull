"use server";

import { after } from "next/server";

import { getCurrentBuilderProfile } from "@/lib/auth/session";
import { isDatabaseConfigured } from "@/lib/db/env";
import { sendEmail } from "@/lib/email/send";
import { EventRegistrationEmail } from "@/lib/email/templates/event-registration";
import { AVAILABILITY_MESSAGE } from "@/lib/events/availability";
import { EVENT_FORMAT_LABEL, eventPath, splitFullName } from "@/lib/events/format";
import { buildEventIcs } from "@/lib/events/ics";
import {
  listSessionsForEvent,
  markConfirmationEmailSent,
  registerForEvent,
  type RegisterOutcome,
} from "@/lib/events/repository";
import { formatSessionWhen } from "@/lib/events/sessions";
import { syncRegistrationToZoho } from "@/lib/events/sync";
import { siteConfig } from "@/lib/site-config";
import { getSiteUrl } from "@/lib/supabase/env";

export type EventRegistrationState =
  | {
      status: "error";
      error: string;
      field: "fullName" | "email" | "eventConsent" | null;
      values: { fullName: string; email: string; newsletterConsent: boolean };
    }
  | {
      status: "registered" | "already_registered";
      email: string;
      newsletterRequested: boolean;
    }
  | null;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NAME = 120;

function readTrimmed(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function isChecked(formData: FormData, key: string): boolean {
  return formData.get(key) === "on";
}

type RegisteredOutcome = Extract<RegisterOutcome, { ok: true }>;

async function sendConfirmation(
  outcome: RegisteredOutcome,
  fullName: string,
  email: string,
): Promise<void> {
  const { event } = outcome;
  const base = getSiteUrl() || siteConfig.url;
  const eventUrl = `${base}${eventPath(event.slug)}`;
  const online = event.format !== "in_person";
  const eventJoinUrl = online ? event.joinUrl : null;
  const sessions = await listSessionsForEvent(event.id);

  const result = await sendEmail({
    to: email,
    subject: `You're registered: ${event.title}`,
    react: EventRegistrationEmail({
      firstName: splitFullName(fullName).firstName,
      eventTitle: event.title,
      formatLabel: EVENT_FORMAT_LABEL[event.format],
      location: event.location,
      schedule: sessions.map((session) => ({
        title: session.title,
        when: formatSessionWhen(session, event.timezone),
        where:
          session.location && session.location !== event.location
            ? session.location
            : null,
        joinUrl:
          online && session.joinUrl && session.joinUrl !== eventJoinUrl
            ? session.joinUrl
            : null,
      })),
      joinUrl: eventJoinUrl,
      eventUrl,
      newsletterRequested: outcome.newsletterRequested,
    }),
    attachments: [
      {
        filename: `${event.slug}.ics`,
        contentType: "text/calendar; charset=utf-8; method=PUBLISH",
        content: buildEventIcs({ ...event, joinUrl: eventJoinUrl }, sessions, {
          eventUrl,
          includeJoinLinks: online,
        }),
      },
    ],
  });
  if (result.ok) {
    await markConfirmationEmailSent(outcome.registrationId);
  } else {
    console.error(
      "[events] confirmation email not sent:",
      outcome.registrationId,
      result,
    );
  }
}

/**
 * Event registration. The registration is saved first; the confirmation email
 * and the Zoho sync run after the response, and their failures are recorded
 * for retry — they can never undo or block a saved registration.
 */
export async function registerForEventAction(
  _prev: EventRegistrationState,
  formData: FormData,
): Promise<EventRegistrationState> {
  const slug = readTrimmed(formData, "slug");
  const fullName = readTrimmed(formData, "fullName")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/\s+/g, " ");
  const email = readTrimmed(formData, "email");
  const eventConsent = isChecked(formData, "eventConsent");
  const newsletterConsent = isChecked(formData, "newsletterConsent");
  const values = { fullName, email, newsletterConsent };

  const fail = (
    error: string,
    field: Extract<EventRegistrationState, { status: "error" }>["field"] = null,
  ): EventRegistrationState => ({ status: "error", error, field, values });

  // Honeypot — bots fill hidden fields; humans leave them empty.
  if (readTrimmed(formData, "website")) {
    return { status: "registered", email, newsletterRequested: false };
  }

  if (!fullName || fullName.length > MAX_NAME) {
    return fail("Enter your full name (max 120 characters).", "fullName");
  }
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return fail("Enter a valid email address.", "email");
  }
  if (!eventConsent) {
    return fail(
      "Please agree to receive emails about this event — we need it to send your confirmation and updates.",
      "eventConsent",
    );
  }
  if (!slug || !isDatabaseConfigured()) {
    return fail("Registration isn't available right now.");
  }

  let outcome: RegisterOutcome;
  try {
    const profile = await getCurrentBuilderProfile();
    outcome = await registerForEvent({
      slug,
      fullName,
      email,
      newsletterConsent,
      userId: profile?.id ?? null,
    });
  } catch (error) {
    console.error("[events] registration failed:", error);
    return fail("We couldn't save your registration. Please try again.");
  }

  if (!outcome.ok) {
    return fail(
      outcome.reason === "not_found"
        ? "This event doesn't exist."
        : AVAILABILITY_MESSAGE[outcome.reason],
    );
  }

  const registered = outcome;
  after(async () => {
    if (registered.created) {
      try {
        await sendConfirmation(registered, fullName, email.toLowerCase());
      } catch (error) {
        console.error("[events] confirmation email failed:", error);
      }
    }
    if (registered.created || registered.newsletterRequested) {
      await syncRegistrationToZoho(registered.registrationId);
    }
  });

  return {
    status: registered.created ? "registered" : "already_registered",
    email,
    newsletterRequested: registered.newsletterRequested,
  };
}
