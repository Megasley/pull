"use client";

import { useState, useTransition } from "react";

import {
  registerForEventAction,
  type EventRegistrationState,
} from "@/app/actions/events";
import { Button } from "@/components/ui/button";
import { EVENT_CONSENT_TEXT, NEWSLETTER_CONSENT_TEXT } from "@/lib/events/consent";

const fieldClassName =
  "mt-1.5 w-full rounded-none border border-border bg-transparent px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive";

const checkboxClassName =
  "mt-0.5 size-4 shrink-0 rounded-none border-border accent-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal";

export function EventRegistrationForm({
  slug,
  eventTitle,
}: {
  slug: string;
  eventTitle: string;
}) {
  const [state, setState] = useState<EventRegistrationState>(null);
  const [pending, startTransition] = useTransition();

  if (state && state.status !== "error") {
    return (
      <div role="status" className="space-y-3">
        <p className="tech-eyebrow">registration // confirmed</p>
        <p className="text-xl font-bold tracking-[-0.02em]">
          {state.status === "registered"
            ? "You're registered."
            : "You're already registered."}
        </p>
        <p className="font-mono text-sm leading-relaxed text-muted-foreground">
          {state.status === "registered"
            ? `We've sent the details for ${eventTitle} to ${state.email}.`
            : `${state.email} already has a spot for ${eventTitle}. Check your inbox for the details.`}
        </p>
        {state.newsletterRequested ? (
          <p className="border-l-2 border-signal pl-3 font-mono text-sm leading-relaxed text-muted-foreground">
            You also asked for the Pull newsletter. Look out for a separate email asking
            you to confirm it.
          </p>
        ) : null}
      </div>
    );
  }

  const error = state?.status === "error" ? state : null;
  const values = error?.values;
  const invalid = (field: string) => (error?.field === field ? true : undefined);

  return (
    <form
      className="relative space-y-5"
      // onSubmit, not `action`: React resets an action form after each
      // submit, which would clear the fields when validation fails.
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(async () => {
          setState(await registerForEventAction(null, formData));
        });
      }}
    >
      {/* Honeypot — hidden from humans */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="event-website">Website</label>
        <input
          id="event-website"
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
        />
      </div>
      <input type="hidden" name="slug" value={slug} />

      <div>
        <label htmlFor="event-full-name" className="text-sm font-medium">
          Full name
        </label>
        <input
          id="event-full-name"
          name="fullName"
          required
          maxLength={120}
          autoComplete="name"
          defaultValue={values?.fullName}
          disabled={pending}
          aria-invalid={invalid("fullName")}
          className={fieldClassName}
        />
      </div>

      <div>
        <label htmlFor="event-email" className="text-sm font-medium">
          Email address
        </label>
        <input
          id="event-email"
          name="email"
          type="email"
          required
          maxLength={254}
          autoComplete="email"
          defaultValue={values?.email}
          disabled={pending}
          aria-invalid={invalid("email")}
          placeholder="you@example.com"
          className={fieldClassName}
        />
      </div>

      <fieldset className="space-y-4 border-t border-border pt-5">
        <legend className="sr-only">Email preferences</legend>

        <label className="flex gap-3 text-sm leading-relaxed">
          <input
            type="checkbox"
            name="eventConsent"
            required
            disabled={pending}
            aria-invalid={invalid("eventConsent")}
            className={checkboxClassName}
          />
          <span>
            {EVENT_CONSENT_TEXT}{" "}
            <span className="font-mono text-[11px] text-muted-foreground">
              (required)
            </span>
          </span>
        </label>

        <label className="flex gap-3 text-sm leading-relaxed">
          <input
            type="checkbox"
            name="newsletterConsent"
            defaultChecked={values?.newsletterConsent ?? false}
            disabled={pending}
            className={checkboxClassName}
          />
          <span>
            {NEWSLETTER_CONSENT_TEXT}{" "}
            <span className="font-mono text-[11px] text-muted-foreground">
              (optional)
            </span>
          </span>
        </label>
      </fieldset>

      {error ? (
        <p className="font-mono text-xs text-destructive" role="alert">
          {error.error}
        </p>
      ) : null}

      <Button type="submit" size="lg" loading={pending} className="w-full">
        Register
      </Button>
      <p className="font-mono text-[11px] leading-relaxed text-muted-foreground">
        Your details are only shared with the Pull team. The newsletter is optional and
        you can unsubscribe anytime.
      </p>
    </form>
  );
}
