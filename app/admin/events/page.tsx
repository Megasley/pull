import Link from "next/link";
import { redirect } from "next/navigation";

import { EmptyState, PageHeader } from "@/components/design-system";
import { EventAvailabilityBadge } from "@/components/events/event-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isAdminRole } from "@/lib/auth/roles";
import { bootstrapCurrentUserProfile } from "@/lib/auth/session";
import { formatEventWhen } from "@/lib/events/format";
import { countFailedSyncs, listAllEvents } from "@/lib/events/repository";
import { isZohoEventsSyncConfigured } from "@/lib/zoho-campaigns/env";

export const metadata = { title: "Admin · Events" };

export default async function AdminEventsPage() {
  const profile = await bootstrapCurrentUserProfile();
  if (!profile) redirect("/sign-in?next=/admin/events");
  if (!isAdminRole(profile.role)) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pt-12 pb-20 sm:px-6 lg:px-8">
        <PageHeader eyebrow="admin // access denied" title="Nice try, builder" />
      </div>
    );
  }

  const [events, failed] = await Promise.all([listAllEvents(), countFailedSyncs()]);
  const zohoReady = isZohoEventsSyncConfigured();

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pt-12 pb-20 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="admin // events"
        title="Events"
        description="Create events and see who registered, what they consented to, and whether each registrant reached Zoho."
        meta={`${events.length} events · ${failed} registration${failed === 1 ? "" : "s"} failed to sync`}
        actions={
          <Button asChild>
            <Link href="/admin/events/new">New event</Link>
          </Button>
        }
      />

      {!zohoReady ? (
        <p className="mt-6 border-l-2 border-signal pl-3 font-mono text-xs leading-relaxed text-muted-foreground">
          Zoho sync is off: set ZOHO_CAMPAIGNS_EVENTS_LIST_KEY (plus the Zoho
          credentials). Registrations are still saved and will sync once it&apos;s set.
        </p>
      ) : null}

      <div className="mt-8">
        {events.length === 0 ? (
          <EmptyState
            title="No events yet"
            description="Create one to open registration."
            actionLabel="New event"
            actionHref="/admin/events/new"
          />
        ) : (
          <ul className="divide-y divide-border border border-border">
            {events.map((event) => (
              <li key={event.id}>
                <Link
                  href={`/admin/events/${event.id}`}
                  className="flex flex-col gap-2 px-4 py-4 hover:bg-muted/30 focus-visible:bg-muted/30 focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {event.status === "draft" ? (
                        <Badge variant="outline">Draft</Badge>
                      ) : (
                        <EventAvailabilityBadge event={event} />
                      )}
                      <p className="font-semibold">{event.title}</p>
                    </div>
                    <p className="mt-1 font-mono text-xs text-muted-foreground">
                      {formatEventWhen(event)}
                    </p>
                  </div>
                  <p className="shrink-0 font-mono text-xs">
                    {event.registeredCount}
                    {event.capacity ? ` / ${event.capacity}` : ""} registered
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
