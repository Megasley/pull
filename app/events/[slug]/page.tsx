import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";

import { EventAvailabilityBadge } from "@/components/events/event-card";
import { EventDescription } from "@/components/events/event-description";
import { EventRegistrationForm } from "@/components/events/event-registration-form";
import { EventSpeakers } from "@/components/events/event-speakers";
import { SiteContainer } from "@/components/layout/site-container";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AVAILABILITY_MESSAGE,
  registrationAvailability,
} from "@/lib/events/availability";
import {
  EVENT_FORMAT_LABEL,
  eventPath,
  formatEventDateTime,
} from "@/lib/events/format";
import { getPublicEventBySlug } from "@/lib/events/repository";
import { extractSpeakers } from "@/lib/events/rich-text";
import { formatSessionTimeRange, groupSessionsByDay } from "@/lib/events/sessions";
import { siteConfig } from "@/lib/site-config";
import { getSiteUrl } from "@/lib/supabase/env";

type EventPageProps = { params: Promise<{ slug: string }> };

function hostOf(url: string | null): string {
  if (!url) return "another site";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "another site";
  }
}

export async function generateMetadata({ params }: EventPageProps): Promise<Metadata> {
  const { slug } = await params;
  const event = await getPublicEventBySlug(slug);
  if (!event) return { title: "Event not found" };
  const url = `${getSiteUrl() || siteConfig.url}${eventPath(event.slug)}`;
  return {
    title: `${event.title} · Events`,
    description: event.summary,
    alternates: { canonical: url },
    openGraph: {
      title: event.title,
      description: event.summary,
      url,
      siteName: siteConfig.name,
      type: "website",
    },
  };
}

export default async function EventPage({ params }: EventPageProps) {
  const { slug } = await params;
  const event = await getPublicEventBySlug(slug);
  if (!event) notFound();

  const availability = registrationAvailability(event, event.registeredCount);
  const spotsLeft =
    event.capacity !== null
      ? Math.max(0, event.capacity - event.registeredCount)
      : null;
  const multi = event.sessions.length > 1;
  const closedForAll =
    event.status === "cancelled" ||
    new Date() >= new Date(event.endsAt ?? event.startsAt);
  const days = groupSessionsByDay(event.sessions, event.timezone);
  // Guest speakers live in the description as `::: speaker` blocks.
  const { speakers, body: about } = extractSpeakers(event.description);
  const facts = [
    multi
      ? {
          label: "Dates",
          value:
            days.length > 1
              ? `${days[0].day} – ${days[days.length - 1].day}`
              : days[0].day,
        }
      : { label: "Starts", value: formatEventDateTime(event.startsAt, event.timezone) },
    multi
      ? {
          label: "Sessions",
          value:
            event.registrationMode === "pull"
              ? `${event.sessions.length} sessions, one registration`
              : `${event.sessions.length} sessions`,
        }
      : event.endsAt
        ? { label: "Ends", value: formatEventDateTime(event.endsAt, event.timezone) }
        : null,
    { label: "Format", value: EVENT_FORMAT_LABEL[event.format] },
    event.location ? { label: "Location", value: event.location } : null,
    event.format !== "in_person" && event.registrationMode === "pull"
      ? { label: "Join link", value: "Sent by email after you register" }
      : null,
    event.registrationMode === "external"
      ? { label: "Registration", value: `On ${hostOf(event.externalRegistrationUrl)}` }
      : null,
    event.registrationMode === "none"
      ? { label: "Registration", value: "Not needed" }
      : null,
    spotsLeft !== null && availability === "open"
      ? { label: "Spots left", value: String(spotsLeft) }
      : null,
    event.allowLateRegistration && multi && availability === "open"
      ? {
          label: "Joining late",
          value: "You can register until the last session starts",
        }
      : null,
  ].filter((fact): fact is { label: string; value: string } => fact !== null);

  return (
    <>
      <header className="brand-fixed bg-signal relative w-full overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="tech-scanline absolute inset-x-0 top-0 h-px bg-ink/40" />
          <div className="tech-grid absolute inset-0 opacity-[0.12]" />
          <div className="absolute top-6 right-6 size-8 border-t-2 border-r-2 border-ink/40 sm:top-8 sm:right-8" />
          <div className="absolute right-6 bottom-6 size-8 border-r-2 border-b-2 border-ink/40 sm:right-8 sm:bottom-8" />
        </div>
        <SiteContainer className="relative pt-8 pb-14 sm:pt-10 sm:pb-16">
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="-ml-2 mb-6 text-ink hover:bg-ink/10"
          >
            <Link href="/events">
              <ArrowLeft className="size-3.5" aria-hidden />
              All events
            </Link>
          </Button>
          <p className="font-mono text-[11px] tracking-[0.14em] text-ink/70 uppercase">
            events // {event.slug}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <EventAvailabilityBadge event={event} />
            <Badge variant="outline" className="border-ink/40 text-ink">
              {EVENT_FORMAT_LABEL[event.format]}
            </Badge>
          </div>
          <h1 className="mt-4 max-w-4xl text-[clamp(2.25rem,6vw,4rem)] leading-[1.02] font-bold tracking-[-0.045em] text-balance text-ink">
            {event.title}
          </h1>
          <p className="mt-4 max-w-2xl font-mono text-sm leading-relaxed text-ink/80 sm:text-base">
            {event.summary}
          </p>
        </SiteContainer>
      </header>

      <SiteContainer className="pt-10 pb-20 sm:pt-12">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-16">
          <div className="min-w-0 max-w-3xl space-y-10">
            <dl className="brand-fixed grid gap-px border border-ink bg-[var(--background)]/15 shadow-[var(--shadow-off-sm)] sm:grid-cols-2">
              {facts.map((fact) => (
                <div
                  key={fact.label}
                  className="bg-ink px-4 py-3 sm:last:odd:col-span-2"
                >
                  <dt className="font-mono text-[10px] tracking-[0.12em] text-signal uppercase">
                    {fact.label}
                  </dt>
                  <dd className="mt-1 text-sm text-[var(--background)]">
                    {fact.value}
                  </dd>
                </div>
              ))}
            </dl>

            {multi ? (
              <section aria-labelledby="schedule-heading" className="space-y-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <h2
                    id="schedule-heading"
                    className="flex items-center gap-3 text-2xl font-bold tracking-[-0.03em]"
                  >
                    <span aria-hidden className="size-3 border border-ink bg-signal" />
                    Schedule
                  </h2>
                  {event.status === "published" ? (
                    <a
                      href={`${eventPath(event.slug)}/calendar.ics`}
                      className="font-mono text-xs underline underline-offset-4 hover:text-muted-foreground"
                    >
                      Add all sessions to calendar
                    </a>
                  ) : null}
                </div>
                <ol className="space-y-6">
                  {days.map((group) => (
                    <li key={group.day}>
                      <h3 className="font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
                        {group.day}
                      </h3>
                      <ul className="mt-2 divide-y divide-border border border-ink bg-card shadow-[var(--shadow-off-sm)]">
                        {group.sessions.map((session) => (
                          <li key={session.id} className="flex items-stretch">
                            <span
                              aria-hidden
                              className="brand-fixed flex w-14 shrink-0 items-center justify-center bg-ink font-mono text-lg font-bold text-signal sm:w-16"
                            >
                              {String(event.sessions.indexOf(session) + 1).padStart(
                                2,
                                "0",
                              )}
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col gap-1 px-4 py-3 sm:flex-row sm:gap-6">
                              <span className="shrink-0 font-mono text-xs sm:w-44 sm:pt-0.5">
                                {formatSessionTimeRange(session, event.timezone)}
                              </span>
                              <span className="min-w-0">
                                <span className="block font-medium">
                                  {session.title ??
                                    `Session ${event.sessions.indexOf(session) + 1}`}
                                </span>
                                {event.registrationMode === "none" &&
                                event.format !== "in_person" &&
                                session.joinUrl ? (
                                  <a
                                    href={session.joinUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block font-mono text-xs underline underline-offset-4"
                                  >
                                    Join this session
                                  </a>
                                ) : null}
                                {session.location &&
                                session.location !== event.location ? (
                                  <span className="block font-mono text-xs text-muted-foreground">
                                    {session.location}
                                  </span>
                                ) : null}
                              </span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}

            <EventSpeakers speakers={speakers} />

            {about ? (
              <section aria-labelledby="about-event-heading" className="space-y-4">
                <h2
                  id="about-event-heading"
                  className="flex items-center gap-3 text-2xl font-bold tracking-[-0.03em]"
                >
                  <span aria-hidden className="size-3 border border-ink bg-signal" />
                  About this event
                </h2>
                <EventDescription source={about} />
              </section>
            ) : null}
          </div>

          <aside
            aria-labelledby="register-heading"
            className="order-first lg:order-last"
          >
            <div className="border border-ink bg-card shadow-[var(--shadow-off)] lg:sticky lg:top-24">
              <div className="brand-fixed bg-signal flex items-center justify-between border-b border-ink px-5 py-2 sm:px-6">
                <span className="font-mono text-[10px] tracking-[0.14em] text-ink uppercase">
                  {multi
                    ? `${event.sessions.length} sessions · one sign-up`
                    : "one sign-up"}
                </span>
                <span
                  aria-hidden
                  className="tech-blink inline-block h-2.5 w-2 bg-ink"
                />
              </div>
              <div className="p-5 sm:p-6">
                <h2
                  id="register-heading"
                  className="text-xl font-bold tracking-[-0.02em]"
                >
                  {event.registrationMode === "none"
                    ? "Attend"
                    : availability === "open" || event.registrationMode === "external"
                      ? "Register"
                      : "Registration"}
                </h2>
                <div className="mt-4 space-y-4">
                  {event.registrationMode === "pull" ? (
                    availability === "open" ? (
                      <EventRegistrationForm
                        slug={event.slug}
                        eventTitle={event.title}
                      />
                    ) : (
                      <p className="font-mono text-sm leading-relaxed text-muted-foreground">
                        {AVAILABILITY_MESSAGE[availability]}
                      </p>
                    )
                  ) : closedForAll ? (
                    <p className="font-mono text-sm leading-relaxed text-muted-foreground">
                      {event.status === "cancelled"
                        ? AVAILABILITY_MESSAGE.cancelled
                        : "This event has ended."}
                    </p>
                  ) : event.registrationMode === "external" &&
                    event.externalRegistrationUrl ? (
                    <>
                      <p className="font-mono text-sm leading-relaxed text-muted-foreground">
                        Registration for this event is handled on{" "}
                        {hostOf(event.externalRegistrationUrl)}.
                      </p>
                      <Button asChild size="lg" className="w-full">
                        <a
                          href={event.externalRegistrationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Register on {hostOf(event.externalRegistrationUrl)}
                          <ExternalLink aria-hidden />
                          <span className="sr-only">(opens in a new tab)</span>
                        </a>
                      </Button>
                    </>
                  ) : (
                    <>
                      <p className="font-mono text-sm leading-relaxed text-muted-foreground">
                        No registration needed.{" "}
                        {event.format === "in_person"
                          ? "Just come along."
                          : "Use the link below when it starts."}
                      </p>
                      {event.format !== "in_person" && event.joinUrl ? (
                        <Button asChild size="lg" className="w-full">
                          <a
                            href={event.joinUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Join the event
                            <ExternalLink aria-hidden />
                            <span className="sr-only">(opens in a new tab)</span>
                          </a>
                        </Button>
                      ) : null}
                    </>
                  )}
                  {event.registrationMode !== "pull" && !closedForAll ? (
                    <a
                      href={`${eventPath(event.slug)}/calendar.ics`}
                      className="block font-mono text-xs underline underline-offset-4 hover:text-muted-foreground"
                    >
                      Add to calendar
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          </aside>
        </div>
      </SiteContainer>
    </>
  );
}
