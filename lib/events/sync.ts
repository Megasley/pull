import type { EventRegistrationRow } from "@/lib/db/schema";
import { ZOHO_EVENT_SOURCE } from "@/lib/events/consent";
import { splitFullName } from "@/lib/events/format";
import {
  claimRegistrationForSync,
  recordSyncResult,
  type ClaimedRegistration,
} from "@/lib/events/repository";
import {
  bulkAddToZohoList,
  subscribeToZohoCampaignsList,
} from "@/lib/zoho-campaigns/client";
import {
  getZohoCampaignsEventsListKey,
  isZohoCampaignsConfigured,
  isZohoEventsSyncConfigured,
} from "@/lib/zoho-campaigns/env";

type SyncStatus = EventRegistrationRow["zohoContactStatus"];

export type SyncOutcome =
  "synced" | "partial" | "failed" | "not_configured" | "nothing_to_do";

function needsSending(status: SyncStatus): boolean {
  return status === "pending" || status === "failed";
}

function describe(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 300);
}

/**
 * Sends one registration's pending Zoho steps:
 *  1. contact → the events list via bulk add (event admin; no opt-in email);
 *  2. newsletter → only if the registrant ticked the box.
 * Each step keeps its own status, so a retry only redoes what failed. Never
 * throws: failures are recorded on the row for the cron and admin retry.
 */
export async function syncRegistrationToZoho(
  registrationId: string,
): Promise<SyncOutcome> {
  if (!isZohoEventsSyncConfigured()) return "not_configured";

  let claimed: ClaimedRegistration | null;
  try {
    claimed = await claimRegistrationForSync(registrationId);
  } catch (error) {
    console.error("[events] could not claim registration for Zoho sync:", error);
    return "failed";
  }
  if (!claimed) return "nothing_to_do";

  const { firstName } = splitFullName(claimed.fullName);
  const errors: string[] = [];
  let sentSomething = false;

  let contactStatus = claimed.zohoContactStatus;
  if (needsSending(contactStatus)) {
    try {
      // Bulk add, not listsubscribe: registrants already agreed to event
      // emails, so they must not get a "confirm your subscription" email for
      // the events list. Email only — names and the event stay in Pull.
      await bulkAddToZohoList(getZohoCampaignsEventsListKey()!, [claimed.email]);
      contactStatus = "synced";
      sentSomething = true;
    } catch (error) {
      contactStatus = "failed";
      errors.push(`events list: ${describe(error)}`);
    }
  }

  let newsletterStatus = claimed.zohoNewsletterStatus;
  let newsletterRequestedAt: string | undefined;
  // Guarded twice: the status is only ever pending when consent was given.
  if (claimed.newsletterConsent && needsSending(newsletterStatus)) {
    if (!isZohoCampaignsConfigured()) {
      newsletterStatus = "failed";
      errors.push("newsletter: ZOHO_CAMPAIGNS_LIST_KEY is not set");
    } else {
      try {
        await subscribeToZohoCampaignsList(claimed.email, {
          source: ZOHO_EVENT_SOURCE,
          firstName,
        });
        newsletterStatus = "synced";
        sentSomething = true;
        newsletterRequestedAt = new Date().toISOString();
      } catch (error) {
        newsletterStatus = "failed";
        errors.push(`newsletter: ${describe(error)}`);
      }
    }
  }

  try {
    await recordSyncResult(claimed.id, {
      zohoContactStatus: contactStatus,
      zohoNewsletterStatus: newsletterStatus,
      error: errors.length > 0 ? errors.join(" | ") : null,
      newsletterRequestedAt,
    });
  } catch (error) {
    // The claim lock expires on its own, so the row is retried later.
    console.error("[events] could not record Zoho sync result:", error);
  }

  if (errors.length === 0) return "synced";
  console.warn("[events] Zoho sync incomplete:", claimed.id, errors);
  return sentSomething ? "partial" : "failed";
}
