"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { saveEventAction } from "@/app/actions/admin-events";
import { Button } from "@/components/ui/button";
import {
  AdminSessionsEditor,
  toDrafts,
} from "@/components/events/admin-sessions-editor";
import type { EventRow, EventSessionRow } from "@/lib/db/schema";
import { cn } from "@/lib/utils";

const fieldClassName =
  "mt-1.5 w-full rounded-none border border-border bg-transparent px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive";

const COMMON_ZONES = [
  "UTC",
  "Africa/Lagos",
  "Africa/Nairobi",
  "Africa/Johannesburg",
  "Africa/Accra",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Kolkata",
  "Asia/Singapore",
];

function Field({
  id,
  label,
  hint,
  children,
  className,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint ? (
        <p className="mt-1 font-mono text-[11px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function AdminEventForm({
  event,
}: {
  event?: EventRow & { sessions: EventSessionRow[] };
}) {
  const router = useRouter();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const zone = event?.timezone ?? "UTC";
  const [mode, setMode] = useState<EventRow["registrationMode"]>(
    event?.registrationMode ?? "pull",
  );
  const invalid = (field: string) => (error?.field === field ? true : undefined);

  return (
    <form
      className="space-y-6"
      // onSubmit keeps edits in place when validation fails (an `action`
      // form would reset to the original values).
      onSubmit={(formEvent) => {
        formEvent.preventDefault();
        const formData = new FormData(formEvent.currentTarget);
        setError(null);
        setSaved(false);
        startTransition(async () => {
          const result = await saveEventAction(event?.id ?? null, formData);
          if (!result.ok) {
            setError({ message: result.error, field: result.field });
            return;
          }
          if (event) {
            setSaved(true);
            router.refresh();
          } else {
            router.push(`/admin/events/${result.id}`);
          }
        });
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="title" label="Title" className="sm:col-span-2">
          <input
            id="title"
            name="title"
            required
            maxLength={140}
            defaultValue={event?.title}
            aria-invalid={invalid("title")}
            className={fieldClassName}
          />
        </Field>
        <Field id="slug" label="Slug" hint="The URL: /events/your-slug">
          <input
            id="slug"
            name="slug"
            required
            maxLength={80}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            defaultValue={event?.slug}
            aria-invalid={invalid("slug")}
            className={fieldClassName}
          />
        </Field>
        <Field id="status" label="Status" hint="Drafts are only visible to admins.">
          <select
            id="status"
            name="status"
            defaultValue={event?.status ?? "draft"}
            className={cn(fieldClassName, "bg-background")}
          >
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </Field>
        <Field
          id="summary"
          label="Summary"
          hint="One line, shown on cards."
          className="sm:col-span-2"
        >
          <input
            id="summary"
            name="summary"
            required
            maxLength={280}
            defaultValue={event?.summary}
            aria-invalid={invalid("summary")}
            className={fieldClassName}
          />
        </Field>
        <Field
          id="description"
          label="Description"
          hint="Blank line between paragraphs. Supports ## Heading, - bullets, **bold** and [text](https://link). Add a guest speaker with a ::: speaker block (name, handle, role, photo, bio lines, then :::)."
          className="sm:col-span-2"
        >
          <textarea
            id="description"
            name="description"
            rows={6}
            maxLength={10000}
            defaultValue={event?.description}
            className={fieldClassName}
          />
        </Field>
        <Field id="timezone" label="Time zone" hint="Session times are in this zone.">
          <input
            id="timezone"
            name="timezone"
            required
            list="timezone-options"
            defaultValue={zone}
            aria-invalid={invalid("timezone")}
            className={fieldClassName}
          />
          <datalist id="timezone-options">
            {COMMON_ZONES.map((zoneName) => (
              <option key={zoneName} value={zoneName} />
            ))}
          </datalist>
        </Field>
        <Field id="format" label="Format">
          <select
            id="format"
            name="format"
            defaultValue={event?.format ?? "online"}
            className={cn(fieldClassName, "bg-background")}
          >
            <option value="online">Online</option>
            <option value="in_person">In person</option>
            <option value="hybrid">Hybrid</option>
          </select>
        </Field>
        <Field
          id="location"
          label="Location"
          hint="Venue or city. Required unless online."
        >
          <input
            id="location"
            name="location"
            maxLength={200}
            defaultValue={event?.location ?? ""}
            aria-invalid={invalid("location")}
            className={fieldClassName}
          />
        </Field>
        <Field
          id="joinUrl"
          label="Join link"
          hint={
            mode === "none"
              ? "Public: shown on the event page, since there's no sign-up."
              : mode === "external"
                ? "Optional. Not shown publicly; the external site handles joining."
                : "Private: only sent in the confirmation email."
          }
        >
          <input
            id="joinUrl"
            name="joinUrl"
            type="url"
            defaultValue={event?.joinUrl ?? ""}
            aria-invalid={invalid("joinUrl")}
            className={fieldClassName}
          />
        </Field>
        <Field
          id="registrationMode"
          label="Registration"
          hint="How people sign up for this event."
        >
          <select
            id="registrationMode"
            name="registrationMode"
            value={mode}
            onChange={(changeEvent) =>
              setMode(changeEvent.target.value as EventRow["registrationMode"])
            }
            className={cn(fieldClassName, "bg-background")}
          >
            <option value="pull">On Pull (form, consents, Zoho)</option>
            <option value="external">External link</option>
            <option value="none">No registration needed</option>
          </select>
        </Field>
        <Field
          id="externalRegistrationUrl"
          label="External registration link"
          hint="e.g. a Luma, Eventbrite or Google Form page."
          className={mode === "external" ? "sm:col-span-2" : "hidden"}
        >
          <input
            id="externalRegistrationUrl"
            name="externalRegistrationUrl"
            type="url"
            placeholder="https://"
            defaultValue={event?.externalRegistrationUrl ?? ""}
            aria-invalid={invalid("externalRegistrationUrl")}
            className={fieldClassName}
          />
        </Field>
        <div className={mode === "pull" ? "contents" : "hidden"}>
          <Field id="capacity" label="Capacity" hint="Blank for unlimited.">
            <input
              id="capacity"
              name="capacity"
              type="number"
              min={1}
              defaultValue={event?.capacity ?? ""}
              aria-invalid={invalid("capacity")}
              className={fieldClassName}
            />
          </Field>
          <label className="flex items-center gap-3 self-end pb-2 text-sm">
            <input
              type="checkbox"
              name="registrationOpen"
              defaultChecked={event?.registrationOpen ?? true}
              className="size-4 accent-[var(--ink)]"
            />
            Registration open
          </label>
          <label className="flex items-start gap-3 text-sm sm:col-span-2">
            <input
              type="checkbox"
              name="allowLateRegistration"
              defaultChecked={event?.allowLateRegistration ?? false}
              className="mt-0.5 size-4 accent-[var(--ink)]"
            />
            <span>
              Allow late registration
              <span className="block font-mono text-[11px] text-muted-foreground">
                Keep registration open until the last session starts, for series people
                can join midway. Otherwise it closes when the first session starts.
              </span>
            </span>
          </label>
        </div>
        <div className="sm:col-span-2">
          <AdminSessionsEditor
            initial={event ? toDrafts(event.sessions, zone) : []}
            invalid={error?.field === "sessions"}
          />
        </div>
      </div>

      {error ? (
        <p className="font-mono text-xs text-destructive" role="alert">
          {error.message}
        </p>
      ) : null}
      {saved ? (
        <p className="font-mono text-xs" role="status">
          Saved.
        </p>
      ) : null}
      <Button type="submit" loading={pending}>
        {event ? "Save changes" : "Create event"}
      </Button>
    </form>
  );
}
