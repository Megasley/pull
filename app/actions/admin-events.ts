"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/app/actions/admin";
import { recordAdminAction } from "@/lib/admin/audit-log";
import {
  createEvent,
  getEventById,
  isEventSlugTaken,
  listRegistrationsForEvent,
  resetSyncAttempts,
  updateEvent,
} from "@/lib/events/repository";
import { syncRegistrationToZoho, type SyncOutcome } from "@/lib/events/sync";
import { parseEventForm } from "@/lib/events/validate";

export type SaveEventResult =
  { ok: true; id: string } | { ok: false; error: string; field?: string };

function gateError(reason: string): string {
  return reason === "forbidden" ? "Admins only." : "Sign in as an admin first.";
}

export async function saveEventAction(
  eventId: string | null,
  formData: FormData,
): Promise<SaveEventResult> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: gateError(gate.reason) };

  const parsed = parseEventForm(formData);
  if (!parsed.ok) return parsed;

  if (await isEventSlugTaken(parsed.input.slug, eventId ?? undefined)) {
    return { ok: false, error: "Another event already uses this slug.", field: "slug" };
  }

  let id = eventId;
  if (id) {
    if (!(await getEventById(id))) return { ok: false, error: "Event not found." };
    await updateEvent(id, parsed.input, parsed.sessions);
  } else {
    id = await createEvent(parsed.input, parsed.sessions, gate.profile.id);
  }

  await recordAdminAction({
    actorUserId: gate.profile.id,
    action: eventId ? "event_update" : "event_create",
    metadata: {
      eventId: id,
      slug: parsed.input.slug,
      status: parsed.input.status,
      sessions: parsed.sessions.length,
    },
  });

  revalidatePath("/admin/events");
  revalidatePath(`/admin/events/${id}`);
  revalidatePath("/events");
  revalidatePath(`/events/${parsed.input.slug}`);
  return { ok: true, id };
}

export type RetrySyncResult =
  { ok: true; outcome: SyncOutcome } | { ok: false; error: string };

/** Retries one registration's Zoho sync now, even if it hit the attempt cap. */
export async function retryRegistrationSyncAction(
  registrationId: string,
  eventId: string,
): Promise<RetrySyncResult> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: gateError(gate.reason) };

  await resetSyncAttempts(registrationId);
  const outcome = await syncRegistrationToZoho(registrationId);

  await recordAdminAction({
    actorUserId: gate.profile.id,
    action: "event_zoho_retry",
    metadata: { registrationId, eventId, outcome },
  });
  revalidatePath(`/admin/events/${eventId}`);
  return { ok: true, outcome };
}

/** Retries every failed or stuck registration for one event, one at a time. */
export async function retryEventSyncsAction(
  eventId: string,
): Promise<
  { ok: true; retried: number; synced: number } | { ok: false; error: string }
> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: gateError(gate.reason) };

  const registrations = await listRegistrationsForEvent(eventId);
  const due = registrations.filter(
    (row) =>
      row.status === "registered" &&
      (["pending", "failed"].includes(row.zohoContactStatus) ||
        ["pending", "failed"].includes(row.zohoNewsletterStatus)),
  );

  let synced = 0;
  for (const row of due) {
    await resetSyncAttempts(row.id);
    if ((await syncRegistrationToZoho(row.id)) === "synced") synced += 1;
  }

  await recordAdminAction({
    actorUserId: gate.profile.id,
    action: "event_zoho_retry",
    metadata: { eventId, retried: due.length, synced },
  });
  revalidatePath(`/admin/events/${eventId}`);
  return { ok: true, retried: due.length, synced };
}
