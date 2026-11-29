import { NextResponse } from "next/server";

import { eventPath } from "@/lib/events/format";
import { buildEventIcs } from "@/lib/events/ics";
import { getPublicEventBySlug } from "@/lib/events/repository";
import { siteConfig } from "@/lib/site-config";
import { getSiteUrl } from "@/lib/supabase/env";

/** Public "Add to calendar" download. Join links only for no-registration events. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const event = await getPublicEventBySlug(slug);
  if (!event || event.status !== "published") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const eventUrl = `${getSiteUrl() || siteConfig.url}${eventPath(event.slug)}`;
  const ics = buildEventIcs(event, event.sessions, {
    eventUrl,
    // Join links are only public for no-registration events.
    includeJoinLinks: event.registrationMode === "none" && event.format !== "in_person",
  });

  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${event.slug}.ics"`,
      "Cache-Control": "public, max-age=300",
    },
  });
}
