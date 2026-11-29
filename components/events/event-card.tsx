import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import {
  AVAILABILITY_MESSAGE,
  registrationAvailability,
} from "@/lib/events/availability";
import { EVENT_FORMAT_LABEL, eventPath, formatEventWhen } from "@/lib/events/format";
import type { EventWithCount } from "@/lib/events/repository";

function dayParts(iso: string, timeZone: string) {
  const date = new Date(iso);
  return {
    month: date.toLocaleDateString("en-US", { month: "short", timeZone }),
    day: date.toLocaleDateString("en-US", { day: "numeric", timeZone }),
  };
}

export function EventAvailabilityBadge({ event }: { event: EventWithCount }) {
  if (event.registrationMode !== "pull") {
    const over = new Date() >= new Date(event.endsAt ?? event.startsAt);
    const label =
      event.status === "cancelled"
        ? "Cancelled"
        : event.status === "draft"
          ? "Draft"
          : over
            ? "Past"
            : event.registrationMode === "external"
              ? "External registration"
              : "No registration needed";
    const live =
      label === "External registration" || label === "No registration needed";
    return (
      <Badge
        variant="outline"
        className={live ? "border-ink bg-signal text-signal-foreground" : undefined}
      >
        {label}
      </Badge>
    );
  }
  const availability = registrationAvailability(event, event.registeredCount);
  if (availability === "open") {
    return (
      <Badge variant="outline" className="border-ink bg-signal text-signal-foreground">
        Registration open
      </Badge>
    );
  }
  const label: Record<Exclude<typeof availability, "open">, string> = {
    full: "Full",
    closed: "Registration closed",
    started: "Past",
    cancelled: "Cancelled",
    unpublished: "Draft",
  };
  return (
    <Badge variant="outline" title={AVAILABILITY_MESSAGE[availability]}>
      {label[availability]}
    </Badge>
  );
}

export function EventCard({ event }: { event: EventWithCount }) {
  const { month, day } = dayParts(event.startsAt, event.timezone);

  return (
    <article className="group relative flex gap-5 border border-border bg-card p-5 transition-[border-color,box-shadow] duration-150 hover:border-ink hover:shadow-[var(--shadow-off-sm)]">
      <div
        className="flex w-14 shrink-0 flex-col items-center border border-ink py-2 text-center"
        aria-hidden
      >
        <span className="font-mono text-[10px] tracking-[0.14em] uppercase">
          {month}
        </span>
        <span className="text-2xl leading-none font-bold">{day}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <EventAvailabilityBadge event={event} />
          <Badge variant="outline">{EVENT_FORMAT_LABEL[event.format]}</Badge>
        </div>
        <h3 className="mt-3 text-lg leading-snug font-bold tracking-[-0.02em]">
          <Link
            href={eventPath(event.slug)}
            className="after:absolute after:inset-0 focus-visible:underline focus-visible:outline-none"
          >
            {event.title}
          </Link>
        </h3>
        <p className="mt-1 font-mono text-xs text-muted-foreground">
          {formatEventWhen(event)}
          {event.location ? ` · ${event.location}` : ""}
        </p>
        <p className="mt-3 line-clamp-2 font-mono text-sm leading-relaxed text-muted-foreground">
          {event.summary}
        </p>
      </div>
    </article>
  );
}
