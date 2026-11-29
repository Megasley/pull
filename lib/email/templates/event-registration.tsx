import { Text } from "@react-email/components";

import { EmailLayout } from "@/lib/email/templates/layout";

export type EventScheduleItem = {
  /** e.g. "Day 1: Setup", or null for single-session events. */
  title: string | null;
  when: string;
  /** Only when it differs from the event's own location / join link. */
  where: string | null;
  joinUrl: string | null;
};

export type EventRegistrationEmailProps = {
  firstName: string;
  eventTitle: string;
  formatLabel: string;
  location: string | null;
  schedule: EventScheduleItem[];
  /** Event-level join link (online/hybrid); only ever sent in this email. */
  joinUrl: string | null;
  eventUrl: string;
  newsletterRequested: boolean;
};

export function EventRegistrationEmail({
  firstName,
  eventTitle,
  formatLabel,
  location,
  schedule,
  joinUrl,
  eventUrl,
  newsletterRequested,
}: EventRegistrationEmailProps) {
  const multi = schedule.length > 1;
  const hasJoinLink = Boolean(joinUrl) || schedule.some((item) => item.joinUrl);

  return (
    <EmailLayout
      preview={`You're registered for ${eventTitle}`}
      title={`You're registered for ${eventTitle}`}
      ctaLabel={joinUrl ? "Join link" : "Event details"}
      ctaHref={joinUrl ?? eventUrl}
    >
      <Text style={{ margin: "0 0 12px" }}>Hi {firstName},</Text>
      <Text style={{ margin: "0 0 12px" }}>
        Your spot is confirmed
        {multi ? ` for all ${schedule.length} sessions` : ""}. Here are the details:
      </Text>
      <Text style={{ margin: "0 0 4px" }}>
        <strong>Format:</strong> {formatLabel}
      </Text>
      {location ? (
        <Text style={{ margin: "0 0 4px" }}>
          <strong>Where:</strong> {location}
        </Text>
      ) : null}

      {multi ? (
        <Text style={{ margin: "16px 0 4px" }}>
          <strong>Schedule</strong>
        </Text>
      ) : null}
      {schedule.map((item, index) => (
        <Text key={`${item.when}-${index}`} style={{ margin: "0 0 8px" }}>
          {multi ? (
            <>
              <strong>{item.title ?? `Session ${index + 1}`}</strong>
              <br />
            </>
          ) : (
            <strong>When: </strong>
          )}
          {item.when}
          {item.where ? (
            <>
              <br />
              Where: {item.where}
            </>
          ) : null}
          {item.joinUrl ? (
            <>
              <br />
              Join: {item.joinUrl}
            </>
          ) : null}
        </Text>
      ))}

      <Text style={{ margin: "12px 0 0" }}>
        The attached calendar file adds {multi ? "every session" : "the event"} to your
        calendar.
        {hasJoinLink
          ? " Keep this email: the join link is just for registered participants."
          : ""}
      </Text>
      {newsletterRequested ? (
        <Text style={{ margin: "16px 0 0" }}>
          You also asked for the Pull newsletter. We&apos;ll send a separate email
          asking you to confirm that.
        </Text>
      ) : null}
      <Text style={{ margin: "16px 0 0", color: "#5c5856", fontSize: "13px" }}>
        You&apos;re getting this because you registered for this event on Pull.
        We&apos;ll only email you about this event unless you opted into the newsletter.
      </Text>
    </EmailLayout>
  );
}
