/**
 * Consent wording shown on the registration form. The exact text a person
 * agreed to is copied onto their registration row, so changing these later
 * never rewrites what earlier registrants consented to.
 */
export const EVENT_CONSENT_TEXT =
  "I agree to receive emails related to this event, including registration confirmation, schedule updates, session reminders, and other important event information.";

export const NEWSLETTER_CONSENT_TEXT =
  "I would also like to receive the Pull newsletter, including open source opportunities, developer resources, upcoming events, product updates, and community news.";

/** Stored on the registration row as the consent source. */
export const EVENT_CONSENT_SOURCE = "pull_event_registration";

/** Source label sent to Zoho for both lists. */
export const ZOHO_EVENT_SOURCE = "Pull Event Registration";
