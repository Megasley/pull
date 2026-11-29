import type { Metadata } from "next";

import { EmptyState, PageHeader, SectionHeader } from "@/components/design-system";
import { EventCard } from "@/components/events/event-card";
import { SiteContainer } from "@/components/layout/site-container";
import { listPublicEvents } from "@/lib/events/repository";
import { siteConfig } from "@/lib/site-config";
import { getSiteUrl } from "@/lib/supabase/env";

const DESCRIPTION =
  "Workshops, meetups, and sessions for open source builders. Register free and get every update by email.";

export function generateMetadata(): Metadata {
  const url = `${getSiteUrl() || siteConfig.url}/events`;
  return {
    title: "Events",
    description: DESCRIPTION,
    alternates: { canonical: url },
    openGraph: {
      title: `Events · ${siteConfig.name}`,
      description: DESCRIPTION,
      url,
      siteName: siteConfig.name,
      type: "website",
    },
  };
}

export default async function EventsPage() {
  const now = new Date();
  const all = await listPublicEvents();
  const isPast = (event: (typeof all)[number]) =>
    new Date(event.endsAt ?? event.startsAt) < now;
  const upcoming = all.filter((event) => !isPast(event));
  const past = all.filter(isPast).reverse();

  return (
    <SiteContainer className="pt-12 pb-20">
      <PageHeader
        eyebrow="ecosystem // events"
        title="Events"
        description={DESCRIPTION}
      />

      <section aria-labelledby="upcoming-heading" className="space-y-6 pt-10">
        <SectionHeader title="Upcoming" titleId="upcoming-heading" />
        {upcoming.length > 0 ? (
          <ul className="grid gap-4 lg:grid-cols-2">
            {upcoming.map((event) => (
              <li key={event.id}>
                <EventCard event={event} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No upcoming events yet"
            description="New events are announced in the Pull newsletter first."
          />
        )}
      </section>

      {past.length > 0 ? (
        <section aria-labelledby="past-heading" className="space-y-6 pt-14">
          <SectionHeader title="Past events" titleId="past-heading" />
          <ul className="grid gap-4 opacity-80 lg:grid-cols-2">
            {past.map((event) => (
              <li key={event.id}>
                <EventCard event={event} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </SiteContainer>
  );
}
