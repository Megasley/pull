import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";

import { EmptyState, PageHeader } from "@/components/design-system";
import { AdminEventForm } from "@/components/events/admin-event-form";
import { AdminRegistrationsTable } from "@/components/events/admin-registrations-table";
import { RetryAllButton } from "@/components/events/admin-sync-buttons";
import { Button } from "@/components/ui/button";
import { isAdminRole } from "@/lib/auth/roles";
import { bootstrapCurrentUserProfile } from "@/lib/auth/session";
import { eventPath } from "@/lib/events/format";
import { getEventById, listRegistrationsForEvent } from "@/lib/events/repository";

export const metadata = { title: "Admin · Event" };

type AdminEventPageProps = { params: Promise<{ id: string }> };

const UUID_RE = /^[0-9a-f-]{36}$/i;

export default async function AdminEventPage({ params }: AdminEventPageProps) {
  const { id } = await params;
  const profile = await bootstrapCurrentUserProfile();
  if (!profile) redirect(`/sign-in?next=/admin/events/${id}`);
  if (!isAdminRole(profile.role)) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pt-12 pb-20 sm:px-6 lg:px-8">
        <PageHeader eyebrow="admin // access denied" title="Nice try, builder" />
      </div>
    );
  }
  if (!UUID_RE.test(id)) notFound();

  const event = await getEventById(id);
  if (!event) notFound();
  const registrations = await listRegistrationsForEvent(id);

  const active = registrations.filter((row) => row.status === "registered");
  const newsletter = active.filter((row) => row.newsletterConsent).length;
  const unsynced = active.filter(
    (row) =>
      ["pending", "failed"].includes(row.zohoContactStatus) ||
      ["pending", "failed"].includes(row.zohoNewsletterStatus),
  ).length;
  const failed = active.filter(
    (row) =>
      row.zohoContactStatus === "failed" || row.zohoNewsletterStatus === "failed",
  ).length;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-12 pb-20 sm:px-6 lg:px-8">
      <Button asChild variant="ghost" size="sm" className="-ml-2 mb-6">
        <Link href="/admin/events">
          <ArrowLeft className="size-3.5" aria-hidden />
          All events
        </Link>
      </Button>
      <PageHeader
        eyebrow={`admin // events // ${event.status}`}
        title={event.title}
        meta={`${active.length} registered · ${newsletter} newsletter opt-ins · ${failed} failed sync`}
        actions={
          event.status !== "draft" ? (
            <Button asChild variant="outline">
              <Link href={eventPath(event.slug)} target="_blank">
                View public page
                <ExternalLink aria-hidden />
              </Link>
            </Button>
          ) : null
        }
      />

      <section aria-labelledby="registrations-heading" className="mt-10 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2
            id="registrations-heading"
            className="text-2xl font-bold tracking-[-0.03em]"
          >
            Registrations
          </h2>
          <RetryAllButton eventId={event.id} count={unsynced} />
        </div>
        <p className="max-w-3xl font-mono text-xs leading-relaxed text-muted-foreground">
          Contact = the Zoho events list (event emails only). Newsletter = the
          newsletter list, sent only for people who opted in. Failed rows retry
          automatically with backoff; use Retry to send one now.
        </p>
        {event.registrationMode !== "pull" ? (
          <p className="border-l-2 border-signal pl-3 font-mono text-xs leading-relaxed text-muted-foreground">
            {event.registrationMode === "external"
              ? `Registration happens on an external site (${event.externalRegistrationUrl ?? "no link set"}), so Pull doesn't collect registrants, consents or Zoho contacts for this event.`
              : "This event doesn't need registration, so Pull doesn't collect registrants for it."}
            {registrations.length > 0
              ? " Earlier Pull registrations are kept below."
              : ""}
          </p>
        ) : null}
        {registrations.length === 0 ? (
          event.registrationMode === "pull" ? (
            <EmptyState title="No registrations yet" />
          ) : null
        ) : (
          <AdminRegistrationsTable eventId={event.id} registrations={registrations} />
        )}
      </section>

      <section aria-labelledby="details-heading" className="mt-14 max-w-3xl space-y-6">
        <h2 id="details-heading" className="text-2xl font-bold tracking-[-0.03em]">
          Event details
        </h2>
        <AdminEventForm event={event} />
      </section>
    </div>
  );
}
