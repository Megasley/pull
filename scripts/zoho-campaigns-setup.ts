/**
 * One-time Zoho Campaigns setup for the newsletter. Reads .env.local.
 *
 *   npm run newsletter:zoho -- token <grant-code>   # prints ZOHO_REFRESH_TOKEN
 *   npm run newsletter:zoho -- lists                # prints list keys
 *   npm run newsletter:zoho -- check                # verifies config, no writes
 *   npm run newsletter:zoho -- events-test <email>  # adds <email> to the events
 *       list via bulk add and reports whether Zoho made it active straight
 *       away (good) or is holding it for an opt-in confirmation (bad)
 *
 * Grant code: api-console.zoho.com → Self Client → Generate Code, with scope
 * "ZohoCampaigns.contact.UPDATE,ZohoCampaigns.contact.READ,ZohoCampaigns.contact.CREATE".
 */
import { loadEnvConfig } from "@next/env";

import {
  bulkAddToZohoList,
  exchangeZohoGrantCode,
  getZohoTokenScopes,
  isEmailOnZohoList,
  listZohoCampaignsMailingLists,
  ZOHO_CAMPAIGNS_SCOPES,
} from "@/lib/zoho-campaigns/client";
import {
  getZohoCampaignsEventsListKey,
  getZohoCampaignsListKey,
  isZohoCampaignsConfigured,
} from "@/lib/zoho-campaigns/env";

async function missingScopes(): Promise<string[]> {
  const granted = await getZohoTokenScopes();
  return ZOHO_CAMPAIGNS_SCOPES.filter((scope) => !granted.includes(scope));
}

// The env helpers read process.env at call time, so loading here is early enough.
loadEnvConfig(process.cwd());

const [command, arg] = process.argv.slice(2);

async function main() {
  if (command === "token") {
    if (!arg) throw new Error("Usage: token <grant-code>");
    const refreshToken = await exchangeZohoGrantCode(arg.trim());
    console.log("Add this to .env.local and to Vercel (Production + Preview):\n");
    console.log(`ZOHO_REFRESH_TOKEN=${refreshToken}`);
    return;
  }

  if (command === "lists") {
    const lists = await listZohoCampaignsMailingLists();
    if (lists.length === 0) {
      console.log("No mailing lists found. Create one in Zoho Campaigns first.");
      return;
    }
    for (const list of lists) console.log(`${list.listkey}  ${list.listname}`);
    console.log("\nSet ZOHO_CAMPAIGNS_LIST_KEY to the key of the newsletter list.");
    return;
  }

  if (command === "check") {
    if (!isZohoCampaignsConfigured()) {
      throw new Error(
        "Missing one of ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN, ZOHO_CAMPAIGNS_LIST_KEY.",
      );
    }
    const lists = await listZohoCampaignsMailingLists();
    const key = getZohoCampaignsListKey();
    const match = lists.find((list) => list.listkey === key);
    if (!match) throw new Error(`ZOHO_CAMPAIGNS_LIST_KEY doesn't match any list.`);
    console.log(`OK — token works and signups go to "${match.listname}".`);
    const missing = await missingScopes();
    if (missing.length > 0) {
      console.log(
        `Token is missing: ${missing.join(", ")} — regenerate it to sync events.`,
      );
    }
    const eventsKey = getZohoCampaignsEventsListKey();
    const eventsList = lists.find((list) => list.listkey === eventsKey);
    console.log(
      eventsKey
        ? eventsList
          ? `Event registrants go to "${eventsList.listname}".`
          : "ZOHO_CAMPAIGNS_EVENTS_LIST_KEY doesn't match any list."
        : "ZOHO_CAMPAIGNS_EVENTS_LIST_KEY isn't set (event sync off).",
    );
    return;
  }

  if (command === "events-test") {
    const email = arg?.trim();
    if (!email || !email.includes("@"))
      throw new Error("Usage: events-test <your-email>");
    const eventsKey = getZohoCampaignsEventsListKey();
    if (!eventsKey) throw new Error("Set ZOHO_CAMPAIGNS_EVENTS_LIST_KEY first.");
    const missing = await missingScopes();
    if (missing.includes("ZohoCampaigns.contact.CREATE")) {
      throw new Error(
        `Token is missing ${missing.join(", ")}. Generate a new code with all three scopes, then run: token <code>`,
      );
    }
    console.log(`Adding ${email} to the events list with bulk add…`);
    await bulkAddToZohoList(eventsKey, [email]);
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      if (await isEmailOnZohoList(eventsKey, email, "active")) {
        console.log(
          "PASS — the contact is active on the events list with no confirmation step. " +
            "Also check that inbox: there should be no 'confirm your subscription' email from Zoho.",
        );
        return;
      }
    }
    console.log(
      "FAIL — the contact isn't active after 30s, so Zoho is holding it for an opt-in " +
        "confirmation. Check the inbox for a Zoho confirmation email. Bulk add won't work " +
        "for event contacts on this account; use Pull as the event record instead.",
    );
    process.exitCode = 2;
    return;
  }

  console.log(
    `Commands: token <grant-code> | lists | check | events-test <email>\nRequired scopes: ${ZOHO_CAMPAIGNS_SCOPES.join(",")}`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
