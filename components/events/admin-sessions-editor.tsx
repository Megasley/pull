"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { EventSessionRow } from "@/lib/db/schema";
import type { SessionDraft } from "@/lib/events/sessions";
import { utcIsoToZonedLocal } from "@/lib/events/timezone";

const fieldClassName =
  "mt-1 w-full rounded-none border border-border bg-transparent px-2.5 py-1.5 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

type Row = SessionDraft & { key: string };

let nextKey = 0;
const newKey = () => `new-${(nextKey += 1)}`;

/** Copies the previous session's times a day later, the common case for series. */
function dayAfter(local: string | undefined): string {
  if (!local) return "";
  const date = new Date(`${local}:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 16);
}

export function toDrafts(sessions: EventSessionRow[], timeZone: string): Row[] {
  return sessions.map((session) => ({
    key: session.id,
    id: session.id,
    title: session.title ?? "",
    start: utcIsoToZonedLocal(session.startsAt, timeZone),
    end: session.endsAt ? utcIsoToZonedLocal(session.endsAt, timeZone) : "",
    location: session.location ?? "",
    joinUrl: session.joinUrl ?? "",
  }));
}

/**
 * Session list for the event form. Posts the rows as JSON in a hidden
 * `sessions` field; times are wall-clock in the event's time zone.
 */
export function AdminSessionsEditor({
  initial,
  invalid,
}: {
  initial: Row[];
  invalid?: boolean;
}) {
  const [rows, setRows] = useState<Row[]>(
    initial.length > 0 ? initial : [{ key: newKey() }],
  );

  const update = (key: string, patch: Partial<SessionDraft>) =>
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );

  // `key` is a local React key, not part of the saved session.
  const serialized = JSON.stringify(
    rows.map((row) => ({
      id: row.id,
      title: row.title,
      start: row.start,
      end: row.end,
      location: row.location,
      joinUrl: row.joinUrl,
    })),
  );

  return (
    <fieldset className="space-y-3" aria-invalid={invalid || undefined}>
      <legend className="text-sm font-medium">Sessions</legend>
      <p className="font-mono text-[11px] text-muted-foreground">
        One registration covers every session. Times are in the event&apos;s time zone.
        Leave location and join link blank to use the event&apos;s.
      </p>
      <input type="hidden" name="sessions" value={serialized} />

      <ol className="space-y-3">
        {rows.map((row, index) => (
          <li key={row.key} className="border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[11px] tracking-[0.12em] text-muted-foreground uppercase">
                Session {index + 1}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={rows.length === 1}
                aria-label={`Remove session ${index + 1}`}
                onClick={() =>
                  setRows((current) => current.filter((r) => r.key !== row.key))
                }
              >
                <Trash2 aria-hidden />
              </Button>
            </div>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className="text-xs sm:col-span-2">
                Title <span className="text-muted-foreground">(optional)</span>
                <input
                  value={row.title ?? ""}
                  maxLength={140}
                  placeholder={`e.g. Day ${index + 1}: Setup`}
                  onChange={(event) => update(row.key, { title: event.target.value })}
                  className={fieldClassName}
                />
              </label>
              <label className="text-xs">
                Starts
                <input
                  type="datetime-local"
                  required
                  value={row.start ?? ""}
                  onChange={(event) => update(row.key, { start: event.target.value })}
                  className={fieldClassName}
                />
              </label>
              <label className="text-xs">
                Ends <span className="text-muted-foreground">(optional)</span>
                <input
                  type="datetime-local"
                  value={row.end ?? ""}
                  onChange={(event) => update(row.key, { end: event.target.value })}
                  className={fieldClassName}
                />
              </label>
              <label className="text-xs">
                Location <span className="text-muted-foreground">(optional)</span>
                <input
                  value={row.location ?? ""}
                  maxLength={200}
                  onChange={(event) =>
                    update(row.key, { location: event.target.value })
                  }
                  className={fieldClassName}
                />
              </label>
              <label className="text-xs">
                Join link <span className="text-muted-foreground">(optional)</span>
                <input
                  type="url"
                  value={row.joinUrl ?? ""}
                  onChange={(event) => update(row.key, { joinUrl: event.target.value })}
                  className={fieldClassName}
                />
              </label>
            </div>
          </li>
        ))}
      </ol>

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          setRows((current) => {
            const last = current[current.length - 1];
            return [
              ...current,
              { key: newKey(), start: dayAfter(last?.start), end: dayAfter(last?.end) },
            ];
          })
        }
      >
        <Plus aria-hidden />
        Add session
      </Button>
    </fieldset>
  );
}
