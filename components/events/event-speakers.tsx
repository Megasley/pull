import Image from "next/image";

import type { EventSpeaker } from "@/lib/events/rich-text";

/** "Featuring" section for guest speakers parsed from the event description. */
export function EventSpeakers({ speakers }: { speakers: EventSpeaker[] }) {
  if (speakers.length === 0) return null;
  return (
    <section aria-labelledby="speakers-heading" className="space-y-5">
      <h2
        id="speakers-heading"
        className="flex items-center gap-3 text-2xl font-bold tracking-[-0.03em]"
      >
        <span aria-hidden className="size-3 border border-ink bg-signal" />
        Featuring
      </h2>
      <ul className="space-y-4">
        {speakers.map((speaker) => (
          <li
            key={speaker.name}
            className="flex flex-col gap-5 border border-ink bg-card p-5 shadow-[var(--shadow-off-sm)] sm:flex-row sm:items-center sm:p-6"
          >
            {speaker.photo ? (
              <div className="relative size-28 shrink-0 border border-ink bg-signal sm:size-32">
                <Image
                  src={speaker.photo}
                  alt={`Photo of ${speaker.name}`}
                  fill
                  sizes="128px"
                  className="object-cover grayscale"
                />
              </div>
            ) : null}
            <div className="min-w-0">
              <p className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                Guest speaker
              </p>
              <p className="mt-1 text-xl font-bold tracking-[-0.02em]">
                {speaker.name}
                {speaker.handle ? (
                  <a
                    href={`https://x.com/${speaker.handle}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ml-2 font-mono text-sm font-normal underline decoration-signal decoration-2 underline-offset-4 hover:decoration-ink"
                  >
                    @{speaker.handle}
                    <span className="sr-only"> on X (opens in a new tab)</span>
                  </a>
                ) : null}
              </p>
              {speaker.role ? (
                <p className="mt-1 font-mono text-xs text-muted-foreground">
                  {speaker.role}
                </p>
              ) : null}
              {speaker.bio ? (
                <p className="mt-3 leading-relaxed">{speaker.bio}</p>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
