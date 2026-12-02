import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  record: vi.fn(),
  register: vi.fn(),
  markSent: vi.fn(),
  listSessions: vi.fn(),
  addContact: vi.fn(),
  subscribeNewsletter: vi.fn(),
  sendEmail: vi.fn(),
  afterCallbacks: [] as Array<() => Promise<void>>,
}));

vi.mock("@/lib/events/repository", () => ({
  claimRegistrationForSync: mocks.claim,
  recordSyncResult: mocks.record,
  registerForEvent: mocks.register,
  markConfirmationEmailSent: mocks.markSent,
  listSessionsForEvent: mocks.listSessions,
}));
vi.mock("@/lib/zoho-campaigns/client", () => ({
  bulkAddToZohoList: mocks.addContact,
  subscribeToZohoCampaignsList: mocks.subscribeNewsletter,
}));
vi.mock("@/lib/email/send", () => ({ sendEmail: mocks.sendEmail }));
vi.mock("@/lib/auth/session", () => ({ getCurrentBuilderProfile: async () => null }));
vi.mock("next/server", () => ({
  after: (callback: () => Promise<void>) => mocks.afterCallbacks.push(callback),
}));

import { registerForEventAction } from "@/app/actions/events";
import {
  registrationAvailability,
  shouldRequestNewsletter,
} from "@/lib/events/availability";
import { EVENT_CONSENT_TEXT, NEWSLETTER_CONSENT_TEXT } from "@/lib/events/consent";
import { formatEventWhen, splitFullName } from "@/lib/events/format";
import { buildEventIcs } from "@/lib/events/ics";
import {
  deriveEventTimes,
  formatSessionTimeRange,
  groupSessionsByDay,
  parseSessions,
} from "@/lib/events/sessions";
import { syncRegistrationToZoho } from "@/lib/events/sync";
import { utcIsoToZonedLocal, zonedLocalToUtcIso } from "@/lib/events/timezone";
import { extractSpeakers, parseInline, parseRichText } from "@/lib/events/rich-text";
import { parseEventForm } from "@/lib/events/validate";

const ZOHO_ENV = {
  ZOHO_CLIENT_ID: "id",
  ZOHO_CLIENT_SECRET: "secret",
  ZOHO_REFRESH_TOKEN: "refresh",
  ZOHO_CAMPAIGNS_LIST_KEY: "newsletter-list",
  ZOHO_CAMPAIGNS_EVENTS_LIST_KEY: "events-list",
};

function claimed(overrides: Record<string, unknown> = {}) {
  return {
    id: "reg-1",
    email: "ada@example.com",
    fullName: "Ada King Lovelace",
    newsletterConsent: false,
    zohoContactStatus: "pending",
    zohoNewsletterStatus: "skipped",
    eventTitle: "Lightning Workshop",
    eventSlug: "lightning-workshop",
    ...overrides,
  };
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.unstubAllEnvs();
  for (const [key, value] of Object.entries(ZOHO_ENV)) vi.stubEnv(key, value);
  vi.stubEnv("DATABASE_URL", "postgres://test");
  Object.values(mocks).forEach((mock) => {
    if (typeof mock === "function" && "mockReset" in mock) mock.mockReset();
  });
  mocks.afterCallbacks.length = 0;
  mocks.addContact.mockResolvedValue(undefined);
  mocks.subscribeNewsletter.mockResolvedValue(undefined);
  mocks.sendEmail.mockResolvedValue({ ok: true, id: "e1" });
  mocks.listSessions.mockResolvedValue([
    {
      id: "11111111-1111-4111-8111-111111111111",
      title: null,
      startsAt: "2026-12-04T16:00:00.000Z",
      endsAt: "2026-12-04T18:00:00.000Z",
      location: null,
      joinUrl: null,
    },
  ]);
});

describe("Zoho sync", () => {
  it("event-only consent: adds the contact to the events list, never the newsletter", async () => {
    mocks.claim.mockResolvedValue(claimed());
    await expect(syncRegistrationToZoho("reg-1")).resolves.toBe("synced");

    // Bulk add (no opt-in email), email only.
    expect(mocks.addContact).toHaveBeenCalledWith("events-list", ["ada@example.com"]);
    expect(mocks.subscribeNewsletter).not.toHaveBeenCalled();
    expect(mocks.record).toHaveBeenCalledWith("reg-1", {
      zohoContactStatus: "synced",
      zohoNewsletterStatus: "skipped",
      error: null,
      newsletterRequestedAt: undefined,
    });
  });

  it("newsletter opt-in: also subscribes to the newsletter with the event source", async () => {
    mocks.claim.mockResolvedValue(
      claimed({ newsletterConsent: true, zohoNewsletterStatus: "pending" }),
    );
    await syncRegistrationToZoho("reg-1");

    expect(mocks.subscribeNewsletter).toHaveBeenCalledWith("ada@example.com", {
      source: "Pull Event Registration",
      firstName: "Ada",
    });
    expect(mocks.record.mock.calls[0][1]).toMatchObject({
      zohoContactStatus: "synced",
      zohoNewsletterStatus: "synced",
      newsletterRequestedAt: expect.any(String),
    });
  });

  it("never sends the newsletter step without consent, even if a status says pending", async () => {
    mocks.claim.mockResolvedValue(
      claimed({ newsletterConsent: false, zohoNewsletterStatus: "pending" }),
    );
    await syncRegistrationToZoho("reg-1");
    expect(mocks.subscribeNewsletter).not.toHaveBeenCalled();
  });

  it("Zoho outage: marks steps failed with the error, never throws", async () => {
    mocks.claim.mockResolvedValue(
      claimed({ newsletterConsent: true, zohoNewsletterStatus: "pending" }),
    );
    mocks.addContact.mockRejectedValue(new Error("Zoho 503"));
    mocks.subscribeNewsletter.mockRejectedValue(new Error("Zoho 503"));

    await expect(syncRegistrationToZoho("reg-1")).resolves.toBe("failed");
    expect(mocks.record.mock.calls[0][1]).toMatchObject({
      zohoContactStatus: "failed",
      zohoNewsletterStatus: "failed",
      error: expect.stringContaining("Zoho 503"),
    });
  });

  it("retry only redoes the step that failed", async () => {
    mocks.claim.mockResolvedValue(
      claimed({
        newsletterConsent: true,
        zohoContactStatus: "synced",
        zohoNewsletterStatus: "failed",
      }),
    );
    await expect(syncRegistrationToZoho("reg-1")).resolves.toBe("synced");
    expect(mocks.addContact).not.toHaveBeenCalled();
    expect(mocks.subscribeNewsletter).toHaveBeenCalledTimes(1);
  });

  it("does nothing when another run holds the row or nothing is left to send", async () => {
    mocks.claim.mockResolvedValue(null);
    await expect(syncRegistrationToZoho("reg-1")).resolves.toBe("nothing_to_do");
    expect(mocks.addContact).not.toHaveBeenCalled();
  });

  it("leaves rows pending when Zoho events sync isn't configured", async () => {
    vi.stubEnv("ZOHO_CAMPAIGNS_EVENTS_LIST_KEY", "");
    await expect(syncRegistrationToZoho("reg-1")).resolves.toBe("not_configured");
    expect(mocks.claim).not.toHaveBeenCalled();
  });
});

describe("newsletter consent decisions", () => {
  const now = new Date("2026-11-20T12:00:00Z");

  it("never requests without a tick", () => {
    expect(shouldRequestNewsletter(null, false, now)).toBe(false);
    expect(
      shouldRequestNewsletter(
        { zohoNewsletterStatus: "skipped", newsletterRequestedAt: null },
        false,
        now,
      ),
    ).toBe(false);
  });

  it("requests on a fresh tick, including after an earlier request (re-consent)", () => {
    expect(shouldRequestNewsletter(null, true, now)).toBe(true);
    expect(
      shouldRequestNewsletter(
        {
          zohoNewsletterStatus: "synced",
          newsletterRequestedAt: "2026-10-01T00:00:00Z",
        },
        true,
        now,
      ),
    ).toBe(true);
  });

  it("doesn't re-send while queued or within 24h", () => {
    expect(
      shouldRequestNewsletter(
        { zohoNewsletterStatus: "pending", newsletterRequestedAt: null },
        true,
        now,
      ),
    ).toBe(false);
    expect(
      shouldRequestNewsletter(
        {
          zohoNewsletterStatus: "synced",
          newsletterRequestedAt: "2026-11-20T08:00:00Z",
        },
        true,
        now,
      ),
    ).toBe(false);
  });
});

describe("registerForEventAction", () => {
  const valid = {
    slug: "lightning-workshop",
    fullName: "Ada Lovelace",
    email: "Ada@Example.com",
    eventConsent: "on",
  };
  const event = {
    id: "ev-1",
    slug: "lightning-workshop",
    title: "Lightning Workshop",
    startsAt: "2026-12-04T16:00:00.000Z",
    timezone: "Africa/Lagos",
    format: "online",
    location: null,
    joinUrl: "https://meet.example/abc",
  };

  it("requires event consent and saves nothing without it", async () => {
    const { eventConsent: _consent, ...withoutConsent } = valid;
    void _consent;
    const result = await registerForEventAction(null, form(withoutConsent));
    expect(result).toMatchObject({ status: "error", field: "eventConsent" });
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it("registers without newsletter when the box is unticked", async () => {
    mocks.register.mockResolvedValue({
      ok: true,
      registrationId: "reg-1",
      event,
      created: true,
      newsletterRequested: false,
    });
    mocks.claim.mockResolvedValue(null);

    const result = await registerForEventAction(null, form(valid));
    expect(result).toEqual({
      status: "registered",
      email: "Ada@Example.com",
      newsletterRequested: false,
    });
    expect(mocks.register).toHaveBeenCalledWith(
      expect.objectContaining({ newsletterConsent: false, fullName: "Ada Lovelace" }),
    );

    for (const callback of mocks.afterCallbacks) await callback();
    const email = mocks.sendEmail.mock.calls[0][0];
    expect(email.to).toBe("ada@example.com");
    expect(email.react.props.ctaHref).toBe("https://meet.example/abc");
    expect(email.attachments[0]).toMatchObject({ filename: "lightning-workshop.ics" });
    // The private join link is in the registrant's calendar file.
    expect(email.attachments[0].content).toContain("Join: https://meet.example/abc");
    expect(JSON.stringify(email.react)).not.toContain("separate email");
    expect(mocks.markSent).toHaveBeenCalledWith("reg-1");
    expect(mocks.claim).toHaveBeenCalledWith("reg-1");
  });

  it("passes newsletter consent through and mentions it in the confirmation", async () => {
    mocks.register.mockResolvedValue({
      ok: true,
      registrationId: "reg-1",
      event,
      created: true,
      newsletterRequested: true,
    });
    mocks.claim.mockResolvedValue(null);

    const result = await registerForEventAction(
      null,
      form({ ...valid, newsletterConsent: "on" }),
    );
    expect(result).toMatchObject({ status: "registered", newsletterRequested: true });
    for (const callback of mocks.afterCallbacks) await callback();
    expect(JSON.stringify(mocks.sendEmail.mock.calls[0][0].react)).toContain(
      "separate email",
    );
  });

  it("an existing registrant isn't re-sent the confirmation", async () => {
    mocks.register.mockResolvedValue({
      ok: true,
      registrationId: "reg-1",
      event,
      created: false,
      newsletterRequested: false,
    });
    const result = await registerForEventAction(null, form(valid));
    expect(result).toMatchObject({ status: "already_registered" });
    for (const callback of mocks.afterCallbacks) await callback();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it("keeps the registration when the email and Zoho both fail", async () => {
    mocks.register.mockResolvedValue({
      ok: true,
      registrationId: "reg-1",
      event,
      created: true,
      newsletterRequested: false,
    });
    mocks.sendEmail.mockResolvedValue({ ok: false, reason: "send_failed" });
    mocks.claim.mockResolvedValue(claimed());
    mocks.addContact.mockRejectedValue(new Error("Zoho down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await registerForEventAction(null, form(valid));
    expect(result).toMatchObject({ status: "registered" });
    for (const callback of mocks.afterCallbacks)
      await expect(callback()).resolves.toBeUndefined();
    expect(mocks.markSent).not.toHaveBeenCalled();
    expect(mocks.record.mock.calls[0][1]).toMatchObject({
      zohoContactStatus: "failed",
    });
  });

  it("explains a full event", async () => {
    mocks.register.mockResolvedValue({ ok: false, reason: "full" });
    await expect(registerForEventAction(null, form(valid))).resolves.toMatchObject({
      status: "error",
      error: "This event is full.",
    });
  });

  it("drops honeypot submissions without saving", async () => {
    await registerForEventAction(null, form({ ...valid, website: "spam" }));
    expect(mocks.register).not.toHaveBeenCalled();
  });
});

describe("event rules", () => {
  const base = {
    status: "published" as const,
    registrationOpen: true,
    capacity: 2,
    startsAt: "2026-12-04T16:00:00.000Z",
    registrationClosesAt: null as string | null,
  };
  const before = new Date("2026-12-01T00:00:00Z");

  it("works out whether registration is open", () => {
    expect(registrationAvailability(base, 1, before)).toBe("open");
    expect(registrationAvailability(base, 2, before)).toBe("full");
    expect(registrationAvailability({ ...base, capacity: null }, 999, before)).toBe(
      "open",
    );
    expect(
      registrationAvailability({ ...base, registrationOpen: false }, 0, before),
    ).toBe("closed");
    expect(registrationAvailability(base, 0, new Date("2026-12-04T16:00:00Z"))).toBe(
      "started",
    );
    expect(registrationAvailability({ ...base, status: "draft" }, 0, before)).toBe(
      "unpublished",
    );
    expect(registrationAvailability({ ...base, status: "cancelled" }, 0, before)).toBe(
      "cancelled",
    );
  });

  it("uses the exact brief wording for both consents", () => {
    expect(EVENT_CONSENT_TEXT).toMatch(
      /^I agree to receive emails related to this event/,
    );
    expect(NEWSLETTER_CONSENT_TEXT).toMatch(
      /^I would also like to receive the Pull newsletter/,
    );
  });

  it("splits names for Zoho", () => {
    expect(splitFullName("Ada")).toEqual({ firstName: "Ada" });
    expect(splitFullName("  Ada  King Lovelace ")).toEqual({
      firstName: "Ada",
      lastName: "King Lovelace",
    });
  });

  it("converts wall-clock times in the event's zone, DST included", () => {
    expect(zonedLocalToUtcIso("2026-12-04T17:00", "Africa/Lagos")).toBe(
      "2026-12-04T16:00:00.000Z",
    );
    expect(zonedLocalToUtcIso("2026-07-01T09:00", "America/New_York")).toBe(
      "2026-07-01T13:00:00.000Z",
    );
    // 02:30 doesn't exist on spring-forward day: shifts forward to 03:30.
    expect(zonedLocalToUtcIso("2026-03-08T02:30", "America/New_York")).toBe(
      "2026-03-08T07:30:00.000Z",
    );
    expect(utcIsoToZonedLocal("2026-12-04T16:00:00.000Z", "Africa/Lagos")).toBe(
      "2026-12-04T17:00",
    );
    expect(zonedLocalToUtcIso("not a date", "UTC")).toBeNull();
  });

  it("validates the admin event form", () => {
    const good = {
      title: "Lightning Workshop",
      slug: "lightning-workshop",
      summary: "Build a tip jar.",
      timezone: "Africa/Lagos",
      sessions: JSON.stringify([
        { start: "2026-12-04T17:00", end: "2026-12-04T19:00" },
      ]),
      format: "online",
      status: "published",
      joinUrl: "https://meet.example/abc",
      capacity: "50",
      registrationOpen: "on",
    };
    expect(parseEventForm(form(good))).toMatchObject({
      ok: true,
      input: {
        startsAt: "2026-12-04T16:00:00.000Z",
        endsAt: "2026-12-04T18:00:00.000Z",
        registrationClosesAt: "2026-12-04T16:00:00.000Z",
        capacity: 50,
        registrationOpen: true,
      },
      sessions: [{ startsAt: "2026-12-04T16:00:00.000Z" }],
    });
    expect(parseEventForm(form({ ...good, slug: "Bad Slug" }))).toMatchObject({
      ok: false,
      field: "slug",
    });
    expect(parseEventForm(form({ ...good, format: "in_person" }))).toMatchObject({
      ok: false,
      field: "location",
    });
    expect(
      parseEventForm(
        form({
          ...good,
          sessions: JSON.stringify([
            { start: "2026-12-04T17:00", end: "2026-12-04T16:00" },
          ]),
        }),
      ),
    ).toMatchObject({ ok: false, field: "sessions" });
    expect(parseEventForm(form({ ...good, sessions: "[]" }))).toMatchObject({
      ok: false,
      field: "sessions",
    });
    expect(parseEventForm(form({ ...good, timezone: "Mars/Base" }))).toMatchObject({
      ok: false,
      field: "timezone",
    });
    // In-person events never keep a join link.
    expect(
      parseEventForm(form({ ...good, format: "in_person", location: "Lagos" })),
    ).toMatchObject({ ok: true, input: { joinUrl: null } });
    expect(
      parseEventForm(
        form({
          ...good,
          format: "in_person",
          location: "Lagos",
          sessions: JSON.stringify([
            { start: "2026-12-04T17:00", joinUrl: "https://meet.example/x" },
          ]),
        }),
      ),
    ).toMatchObject({ ok: true, sessions: [{ joinUrl: null }] });
  });

  it("handles external and no-registration events", () => {
    const good = {
      title: "Meetup",
      slug: "meetup",
      summary: "Monthly meetup.",
      timezone: "Africa/Lagos",
      sessions: JSON.stringify([{ start: "2026-12-04T17:00" }]),
      format: "online",
      status: "published",
      capacity: "25",
      registrationOpen: "",
      allowLateRegistration: "on",
    };
    expect(
      parseEventForm(form({ ...good, registrationMode: "external" })),
    ).toMatchObject({
      ok: false,
      field: "externalRegistrationUrl",
    });
    expect(
      parseEventForm(
        form({
          ...good,
          registrationMode: "external",
          externalRegistrationUrl: "http://lu.ma/insecure",
        }),
      ),
    ).toMatchObject({ ok: false, field: "externalRegistrationUrl" });
    // Pull-only settings are ignored for other registration types.
    expect(
      parseEventForm(
        form({
          ...good,
          registrationMode: "external",
          externalRegistrationUrl: "https://lu.ma/pull-meetup",
        }),
      ),
    ).toMatchObject({
      ok: true,
      input: {
        registrationMode: "external",
        externalRegistrationUrl: "https://lu.ma/pull-meetup",
        capacity: null,
        registrationOpen: true,
        allowLateRegistration: false,
      },
    });
    expect(
      parseEventForm(
        form({
          ...good,
          registrationMode: "none",
          externalRegistrationUrl: "https://lu.ma/ignored",
        }),
      ),
    ).toMatchObject({
      ok: true,
      input: { registrationMode: "none", externalRegistrationUrl: null },
    });
    expect(parseEventForm(form({ ...good, registrationMode: "bogus" }))).toMatchObject({
      ok: false,
      field: "registrationMode",
    });
  });

  it("includes join links in the public calendar only when asked", () => {
    const session = {
      id: "s1",
      title: null,
      startsAt: "2026-12-10T16:00:00.000Z",
      endsAt: null,
      location: null,
      joinUrl: "https://meet.example/open",
    };
    const event = {
      title: "Open call",
      summary: "s",
      location: null,
      slug: "open-call",
    };
    const options = { eventUrl: "https://pullos.dev/events/open-call" };
    expect(
      buildEventIcs(event, [session], { ...options, includeJoinLinks: true }),
    ).toContain("meet.example/open");
    expect(
      buildEventIcs(event, [session], { ...options, includeJoinLinks: false }),
    ).not.toContain("meet.example/open");
  });

  it("keeps late registration open until the last session starts", () => {
    const late = { ...base, registrationClosesAt: "2026-12-06T16:00:00.000Z" };
    const between = new Date("2026-12-05T00:00:00Z");
    expect(registrationAvailability(base, 0, between)).toBe("started");
    expect(registrationAvailability(late, 0, between)).toBe("open");
    expect(registrationAvailability(late, 0, new Date("2026-12-06T16:00:00Z"))).toBe(
      "started",
    );
  });
});

describe("multi-session events", () => {
  const zone = "Africa/Lagos";
  const drafts = [
    { title: "Day 2: Build", start: "2026-12-11T17:00", end: "2026-12-11T19:00" },
    { title: "Day 1: Setup", start: "2026-12-10T17:00", end: "2026-12-10T19:00" },
    { title: "Day 2: Demos", start: "2026-12-11T20:00", location: "Lagos hub" },
  ];

  it("parses, sorts and validates sessions", () => {
    const result = parseSessions(JSON.stringify(drafts), zone);
    expect(result.ok && result.sessions.map((session) => session.title)).toEqual([
      "Day 1: Setup",
      "Day 2: Build",
      "Day 2: Demos",
    ]);
    expect(result.ok && result.sessions[0].startsAt).toBe("2026-12-10T16:00:00.000Z");
    expect(parseSessions("not json", zone)).toMatchObject({ ok: false });
    expect(
      parseSessions(
        JSON.stringify([{ start: "2026-12-10T17:00", joinUrl: "ftp://x" }]),
        zone,
      ),
    ).toMatchObject({ ok: false, error: expect.stringContaining("Session 1") });
    expect(
      parseSessions(JSON.stringify(Array.from({ length: 51 }, () => drafts[0])), zone),
    ).toMatchObject({ ok: false });
  });

  it("keeps ids of existing sessions and drops malformed ones", () => {
    const result = parseSessions(
      JSON.stringify([
        { id: "11111111-1111-4111-8111-111111111111", start: "2026-12-10T17:00" },
        { id: "not-a-uuid", start: "2026-12-11T17:00" },
      ]),
      zone,
    );
    expect(result.ok && result.sessions.map((session) => session.id)).toEqual([
      "11111111-1111-4111-8111-111111111111",
      undefined,
    ]);
  });

  it("derives event times from its sessions", () => {
    const result = parseSessions(JSON.stringify(drafts), zone);
    if (!result.ok) throw new Error("expected sessions");
    expect(deriveEventTimes(result.sessions, false)).toEqual({
      startsAt: "2026-12-10T16:00:00.000Z",
      endsAt: "2026-12-11T19:00:00.000Z",
      registrationClosesAt: "2026-12-10T16:00:00.000Z",
    });
    expect(deriveEventTimes(result.sessions, true).registrationClosesAt).toBe(
      "2026-12-11T19:00:00.000Z",
    );
    // A single session with no end keeps the event's end empty.
    expect(
      deriveEventTimes([{ startsAt: "2026-12-10T16:00:00.000Z", endsAt: null }], false),
    ).toMatchObject({ endsAt: null });
  });

  it("groups the schedule by day in the event's zone", () => {
    const result = parseSessions(JSON.stringify(drafts), zone);
    if (!result.ok) throw new Error("expected sessions");
    const sessions = result.sessions.map((session, index) => ({
      ...session,
      id: String(index),
    }));
    const days = groupSessionsByDay(sessions, zone);
    expect(days.map((day) => [day.day, day.sessions.length])).toEqual([
      ["Thursday, December 10, 2026", 1],
      ["Friday, December 11, 2026", 2],
    ]);
    expect(formatSessionTimeRange(sessions[0], zone)).toBe("5:00 PM – 7:00 PM GMT+1");
  });

  it("summarises multi-session events on cards", () => {
    expect(
      formatEventWhen({
        startsAt: "2026-12-10T16:00:00.000Z",
        endsAt: "2026-12-11T19:00:00.000Z",
        timezone: zone,
        sessionCount: 3,
      }),
    ).toBe("Dec 10 – Dec 11, 2026 · 3 sessions");
  });

  it("builds a calendar file with one entry per session", () => {
    const ics = buildEventIcs(
      {
        title: "Bitcoin, Builders; and You",
        summary:
          "A long summary that goes on and on, long enough to need folding at seventy five octets.",
        location: "Online",
        slug: "bootcamp",
        joinUrl: "https://meet.example/private",
      },
      [
        {
          id: "s1",
          title: "Day 1",
          startsAt: "2026-12-10T16:00:00.000Z",
          endsAt: "2026-12-10T18:00:00.000Z",
          location: null,
          joinUrl: null,
        },
        {
          id: "s2",
          title: null,
          startsAt: "2026-12-11T16:00:00.000Z",
          endsAt: null,
          location: "Lagos hub",
          joinUrl: null,
        },
      ],
      {
        eventUrl: "https://pullos.dev/events/bootcamp",
        includeJoinLinks: false,
        now: new Date("2026-11-20T00:00:00Z"),
      },
    );
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain("UID:s1@pullos.dev");
    expect(ics).toContain("DTSTART:20261210T160000Z");
    // No end → one hour.
    expect(ics).toContain("DTEND:20261211T170000Z");
    expect(ics).toContain("SUMMARY:Bitcoin\\, Builders\\; and You: Session 2");
    expect(ics).toContain("LOCATION:Lagos hub");
    // The public file never carries the private join link.
    expect(ics).not.toContain("meet.example");
    // Lines are folded at 75 octets with CRLF + space.
    for (const line of ics.split("\r\n")) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(ics).toMatch(/\r\n /);
  });
});

describe("event description formatting", () => {
  it("parses headings, bullets, bold and https links", () => {
    const blocks = parseRichText(
      "Join [Lightning Labs](https://lightning.engineering) now.\n\n## Who it's for\n- **New** devs\n- Builders",
    );
    expect(blocks).toEqual([
      {
        type: "paragraph",
        children: [
          { type: "text", text: "Join " },
          {
            type: "link",
            text: "Lightning Labs",
            href: "https://lightning.engineering",
          },
          { type: "text", text: " now." },
        ],
      },
      { type: "heading", children: [{ type: "text", text: "Who it's for" }] },
      {
        type: "list",
        items: [
          [
            { type: "bold", children: [{ type: "text", text: "New" }] },
            { type: "text", text: " devs" },
          ],
          [{ type: "text", text: "Builders" }],
        ],
      },
    ]);
  });

  it("leaves non-https links and HTML as plain text", () => {
    expect(parseInline("[x](javascript:alert(1)) <b>hi</b> [y](http://a.b)")).toEqual([
      { type: "text", text: "[x](javascript:alert(1)) <b>hi</b> [y](http://a.b)" },
    ]);
  });
});

describe("event speakers", () => {
  it("extracts speaker blocks and leaves the rest of the description", () => {
    const { speakers, body } = extractSpeakers(
      "Intro.\n\n::: speaker\nname: Hannah\nhandle: @hmichellerose\nrole: Developer Outreach Lead at Lightning Labs\nphoto: /events/speakers/hannah.jpg\nbio: Joins us.\n:::\n\nOutro.",
    );
    expect(speakers).toEqual([
      {
        name: "Hannah",
        handle: "hmichellerose",
        role: "Developer Outreach Lead at Lightning Labs",
        photo: "/events/speakers/hannah.jpg",
        bio: "Joins us.",
      },
    ]);
    expect(body).toBe("Intro.\n\nOutro.");
  });

  it("drops unsafe photos and handles", () => {
    const { speakers } = extractSpeakers(
      "::: speaker\nname: X\nhandle: bad/handle\nphoto: https://evil.example/x.jpg\n:::",
    );
    expect(speakers[0]).toMatchObject({ handle: null, photo: null });
  });
});
