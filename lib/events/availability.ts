import type { EventRegistrationRow, EventRow } from "@/lib/db/schema";

export type RegistrationAvailability =
  "open" | "full" | "closed" | "started" | "cancelled" | "unpublished";

/** Whether a new registration can be accepted right now, and if not, why. */
export function registrationAvailability(
  event: Pick<
    EventRow,
    "status" | "registrationOpen" | "capacity" | "startsAt" | "registrationClosesAt"
  >,
  registeredCount: number,
  now: Date = new Date(),
): RegistrationAvailability {
  if (event.status === "cancelled") return "cancelled";
  if (event.status !== "published") return "unpublished";
  // Closes when the first session starts, or the last one if the event
  // allows late registration (registrationClosesAt is derived on save).
  if (now >= new Date(event.registrationClosesAt ?? event.startsAt)) return "started";
  if (!event.registrationOpen) return "closed";
  if (event.capacity !== null && registeredCount >= event.capacity) return "full";
  return "open";
}

export const AVAILABILITY_MESSAGE: Record<
  Exclude<RegistrationAvailability, "open">,
  string
> = {
  full: "This event is full.",
  closed: "Registration for this event is closed.",
  started: "This event has already started.",
  cancelled: "This event has been cancelled.",
  unpublished: "This event isn't open for registration.",
};

const NEWSLETTER_REREQUEST_MS = 24 * 60 * 60 * 1000;

/**
 * Whether this submission should (re)send a newsletter request to Zoho.
 * Never without a tick. A tick is fresh consent each time — e.g. after an
 * unsubscribe in Zoho, which then makes them confirm by email — but skip it
 * while a request is queued or went out in the last 24h, so resubmitting the
 * form doesn't spam them with confirmation emails.
 */
export function shouldRequestNewsletter(
  existing: Pick<
    EventRegistrationRow,
    "zohoNewsletterStatus" | "newsletterRequestedAt"
  > | null,
  ticked: boolean,
  now: Date = new Date(),
): boolean {
  if (!ticked) return false;
  if (!existing) return true;
  if (existing.zohoNewsletterStatus === "pending") return false;
  if (
    existing.newsletterRequestedAt &&
    now.getTime() - new Date(existing.newsletterRequestedAt).getTime() <
      NEWSLETTER_REREQUEST_MS
  ) {
    return false;
  }
  return true;
}
