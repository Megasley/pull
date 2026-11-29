import { RetryRegistrationButton } from "@/components/events/admin-sync-buttons";
import { Badge } from "@/components/ui/badge";
import type { EventRegistrationRow } from "@/lib/db/schema";
import { cn } from "@/lib/utils";

function when(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  });
}

const SYNC_STYLE: Record<EventRegistrationRow["zohoContactStatus"], string> = {
  synced: "border-border text-foreground",
  pending: "border-border text-muted-foreground",
  failed: "border-destructive/50 bg-destructive/10 text-destructive",
  skipped: "border-transparent text-muted-foreground",
};

function SyncBadge({
  status,
  label,
}: {
  status: EventRegistrationRow["zohoContactStatus"];
  label: string;
}) {
  return (
    <Badge variant="outline" className={cn("normal-case", SYNC_STYLE[status])}>
      {label}: {status}
    </Badge>
  );
}

/** Admin-only. Shows consent records and Zoho sync state per registrant. */
export function AdminRegistrationsTable({
  eventId,
  registrations,
}: {
  eventId: string;
  registrations: EventRegistrationRow[];
}) {
  return (
    <div className="overflow-x-auto border border-border">
      <table className="w-full min-w-[920px] text-left text-sm">
        <thead className="border-b border-border bg-muted/40 font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
          <tr>
            <th scope="col" className="px-3 py-2.5 font-normal">
              Registrant
            </th>
            <th scope="col" className="px-3 py-2.5 font-normal">
              Registered
            </th>
            <th scope="col" className="px-3 py-2.5 font-normal">
              Event emails
            </th>
            <th scope="col" className="px-3 py-2.5 font-normal">
              Newsletter
            </th>
            <th scope="col" className="px-3 py-2.5 font-normal">
              Zoho
            </th>
            <th scope="col" className="px-3 py-2.5 font-normal">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {registrations.map((row) => {
            const unsynced =
              row.status === "registered" &&
              (["pending", "failed"].includes(row.zohoContactStatus) ||
                ["pending", "failed"].includes(row.zohoNewsletterStatus));
            return (
              <tr key={row.id} className="align-top">
                <td className="px-3 py-3">
                  <p className="font-medium">{row.fullName}</p>
                  <p className="font-mono text-xs text-muted-foreground">{row.email}</p>
                  {row.status === "cancelled" ? (
                    <Badge variant="outline" className="mt-1">
                      Cancelled
                    </Badge>
                  ) : null}
                </td>
                <td className="px-3 py-3 font-mono text-xs">
                  {when(row.createdAt)}
                  <p className="text-muted-foreground">
                    {row.confirmationEmailSentAt
                      ? "Confirmation sent"
                      : "Confirmation not sent"}
                  </p>
                </td>
                <td className="px-3 py-3 font-mono text-xs">
                  Agreed
                  <p className="text-muted-foreground">{when(row.eventConsentAt)}</p>
                </td>
                <td className="px-3 py-3 font-mono text-xs">
                  {row.newsletterConsent ? (
                    <>
                      Opted in
                      <p className="text-muted-foreground">
                        {when(row.newsletterConsentAt)}
                      </p>
                      {row.newsletterRequestedAt ? (
                        <p className="text-muted-foreground">
                          Sent to Zoho {when(row.newsletterRequestedAt)}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-muted-foreground">Not opted in</span>
                  )}
                </td>
                <td className="px-3 py-3">
                  <div className="flex flex-col items-start gap-1">
                    <SyncBadge status={row.zohoContactStatus} label="Contact" />
                    <SyncBadge status={row.zohoNewsletterStatus} label="Newsletter" />
                  </div>
                  {row.zohoLastError ? (
                    <p
                      className="mt-1 max-w-[240px] font-mono text-[10px] break-words text-destructive"
                      title={row.zohoLastError}
                    >
                      {row.zohoLastError.slice(0, 140)}
                    </p>
                  ) : null}
                  {row.zohoSyncAttempts > 0 ? (
                    <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                      {row.zohoSyncAttempts} attempt
                      {row.zohoSyncAttempts === 1 ? "" : "s"}
                    </p>
                  ) : null}
                </td>
                <td className="px-3 py-3">
                  {unsynced ? (
                    <RetryRegistrationButton
                      registrationId={row.id}
                      eventId={eventId}
                    />
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
