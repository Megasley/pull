import { NextResponse } from "next/server";

import { listRegistrationIdsDueForSync } from "@/lib/events/repository";
import { syncRegistrationToZoho, type SyncOutcome } from "@/lib/events/sync";
import { isZohoEventsSyncConfigured } from "@/lib/zoho-campaigns/env";

export const runtime = "nodejs";
export const maxDuration = 60;

const BATCH = 25;
const TIME_BUDGET_MS = 45_000;

/**
 * Retries event registrations whose Zoho sync is pending or failed, with
 * exponential backoff and an attempt cap (see listRegistrationIdsDueForSync).
 * Safe to run often and concurrently: each row is claimed before sending.
 * Secure with Authorization: Bearer $CRON_SECRET.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isZohoEventsSyncConfigured()) {
    return NextResponse.json({ ok: true, skipped: "zoho_events_not_configured" });
  }

  const started = Date.now();
  const tally: Partial<Record<SyncOutcome, number>> = {};
  try {
    const ids = await listRegistrationIdsDueForSync(BATCH);
    for (const id of ids) {
      if (Date.now() - started > TIME_BUDGET_MS) break;
      const outcome = await syncRegistrationToZoho(id);
      tally[outcome] = (tally[outcome] ?? 0) + 1;
    }
    console.info("[event-zoho-sync-cron]", { due: ids.length, ...tally });
    return NextResponse.json({ ok: true, due: ids.length, ...tally });
  } catch (error) {
    console.error("[event-zoho-sync-cron] failed:", error);
    return NextResponse.json({ ok: false, error: "sync_failed" }, { status: 500 });
  }
}
