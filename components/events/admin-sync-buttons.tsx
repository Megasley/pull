"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  retryEventSyncsAction,
  retryRegistrationSyncAction,
} from "@/app/actions/admin-events";
import { Button } from "@/components/ui/button";

const OUTCOME_LABEL: Record<string, string> = {
  synced: "Synced",
  partial: "Partly synced",
  failed: "Still failing",
  not_configured: "Zoho not configured",
  nothing_to_do: "Nothing to retry",
};

export function RetryRegistrationButton({
  registrationId,
  eventId,
}: {
  registrationId: string;
  eventId: string;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        size="xs"
        variant="outline"
        loading={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await retryRegistrationSyncAction(registrationId, eventId);
            setMessage(result.ok ? OUTCOME_LABEL[result.outcome] : result.error);
            router.refresh();
          })
        }
      >
        Retry
      </Button>
      {message ? (
        <span role="status" className="font-mono text-[10px] text-muted-foreground">
          {message}
        </span>
      ) : null}
    </span>
  );
}

export function RetryAllButton({ eventId, count }: { eventId: string; count: number }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <span className="inline-flex items-center gap-3">
      <Button
        size="sm"
        variant="outline"
        loading={pending}
        disabled={count === 0}
        onClick={() =>
          startTransition(async () => {
            const result = await retryEventSyncsAction(eventId);
            setMessage(
              result.ok
                ? `Retried ${result.retried}, ${result.synced} synced.`
                : result.error,
            );
            router.refresh();
          })
        }
      >
        Retry {count} unsynced
      </Button>
      {message ? (
        <span role="status" className="font-mono text-xs text-muted-foreground">
          {message}
        </span>
      ) : null}
    </span>
  );
}
