import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users";

/** draft (admin only) → published (public) → cancelled (public, closed). */
export const eventStatusEnum = pgEnum("event_status", [
  "draft",
  "published",
  "cancelled",
]);

export const eventFormatEnum = pgEnum("event_format", [
  "online",
  "in_person",
  "hybrid",
]);

/**
 * pull = Pull's own form (consents, capacity, Zoho); external = a link to
 * another site's registration; none = no sign-up needed (join link public).
 */
export const eventRegistrationModeEnum = pgEnum("event_registration_mode", [
  "pull",
  "external",
  "none",
]);

export const eventRegistrationStatusEnum = pgEnum("event_registration_status", [
  "registered",
  "cancelled",
]);

/**
 * Per-step Zoho sync state. `skipped` = nothing to send (e.g. no newsletter
 * consent). Only `pending` and `failed` rows are ever (re)sent.
 */
export const zohoSyncStatusEnum = pgEnum("zoho_sync_status", [
  "pending",
  "synced",
  "failed",
  "skipped",
]);

/** Admin-created events with a public page and registration form. */
export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    /** Plain text; blank lines separate paragraphs. */
    description: text("description").notNull().default(""),
    /** First session's start, derived on save (kept for sorting and listing). */
    startsAt: timestamp("starts_at", { withTimezone: true, mode: "string" }).notNull(),
    /** Last session's end (or start), derived on save. */
    endsAt: timestamp("ends_at", { withTimezone: true, mode: "string" }),
    /** IANA zone the event is listed in, e.g. "Africa/Lagos". */
    timezone: text("timezone").notNull().default("UTC"),
    format: eventFormatEnum("format").notNull(),
    /** Venue or city for in-person/hybrid events. Public. */
    location: text("location"),
    /** Join link for online/hybrid events. Private (confirmation email only),
     *  except for no-registration events, where it's shown publicly. */
    joinUrl: text("join_url"),
    registrationMode: eventRegistrationModeEnum("registration_mode")
      .notNull()
      .default("pull"),
    /** Where to register when registrationMode = external. */
    externalRegistrationUrl: text("external_registration_url"),
    /** Null = unlimited. Only applies to Pull registration. */
    capacity: integer("capacity"),
    registrationOpen: boolean("registration_open").notNull().default(true),
    /** Keep registration open until the last session starts (series people
     *  can join midway) instead of closing at the first. */
    allowLateRegistration: boolean("allow_late_registration").notNull().default(false),
    /** Derived on save from the sessions and allowLateRegistration. */
    registrationClosesAt: timestamp("registration_closes_at", {
      withTimezone: true,
      mode: "string",
    }),
    status: eventStatusEnum("status").notNull().default("draft"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("events_slug_key").on(table.slug),
    index("events_status_starts_at_idx").on(table.status, table.startsAt),
  ],
);

/**
 * The scheduled parts of an event. Every event has at least one. Registration
 * is per event (it covers every session); sessions can override the event's
 * location and join link, e.g. a hybrid series with one in-person day.
 */
export const eventSessions = pgTable(
  "event_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** Optional, e.g. "Day 1: Setup". */
    title: text("title"),
    startsAt: timestamp("starts_at", { withTimezone: true, mode: "string" }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true, mode: "string" }),
    /** Overrides the event location for this session. */
    location: text("location"),
    /** Overrides the event join link. Private, like the event's. */
    joinUrl: text("join_url"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("event_sessions_event_starts_idx").on(table.eventId, table.startsAt),
  ],
);

/**
 * One row per (event, email). Event consent and newsletter consent are kept
 * as separate records — each with its own timestamp and the exact wording
 * agreed to — and synced to Zoho as separate steps. Pull's row is the source
 * of truth: Zoho sync failures never remove or block a registration.
 */
export const eventRegistrations = pgTable(
  "event_registrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** Set when the registrant was signed in; guests can register too. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    fullName: text("full_name").notNull(),
    /** Lowercased. */
    email: text("email").notNull(),
    status: eventRegistrationStatusEnum("status").notNull().default("registered"),

    // Event communications consent — required to register.
    eventConsentAt: timestamp("event_consent_at", {
      withTimezone: true,
      mode: "string",
    }).notNull(),
    eventConsentText: text("event_consent_text").notNull(),

    // Newsletter consent — optional, never preselected.
    newsletterConsent: boolean("newsletter_consent").notNull().default(false),
    newsletterConsentAt: timestamp("newsletter_consent_at", {
      withTimezone: true,
      mode: "string",
    }),
    newsletterConsentText: text("newsletter_consent_text"),
    /** Where consent was given, e.g. "pull_event_registration". */
    consentSource: text("consent_source").notNull(),

    // Zoho: event contact list, then (only with consent) the newsletter list.
    zohoContactStatus: zohoSyncStatusEnum("zoho_contact_status")
      .notNull()
      .default("pending"),
    zohoNewsletterStatus: zohoSyncStatusEnum("zoho_newsletter_status")
      .notNull()
      .default("skipped"),
    zohoSyncAttempts: integer("zoho_sync_attempts").notNull().default(0),
    zohoLastError: text("zoho_last_error"),
    zohoLastAttemptAt: timestamp("zoho_last_attempt_at", {
      withTimezone: true,
      mode: "string",
    }),
    /** Claimed by a sync run until this time, so two runs never send the same row. */
    zohoLockedUntil: timestamp("zoho_locked_until", {
      withTimezone: true,
      mode: "string",
    }),
    zohoSyncedAt: timestamp("zoho_synced_at", { withTimezone: true, mode: "string" }),
    /** When Zoho accepted the newsletter request (confirmation then pending in Zoho). */
    newsletterRequestedAt: timestamp("newsletter_requested_at", {
      withTimezone: true,
      mode: "string",
    }),

    confirmationEmailSentAt: timestamp("confirmation_email_sent_at", {
      withTimezone: true,
      mode: "string",
    }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("event_registrations_event_email_key").on(table.eventId, table.email),
    index("event_registrations_event_created_idx").on(table.eventId, table.createdAt),
    index("event_registrations_zoho_retry_idx").on(
      table.zohoContactStatus,
      table.zohoNewsletterStatus,
    ),
  ],
);

export type EventRow = typeof events.$inferSelect;
export type EventRegistrationRow = typeof eventRegistrations.$inferSelect;
export type EventSessionRow = typeof eventSessions.$inferSelect;
