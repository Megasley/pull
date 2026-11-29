import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PageHeader } from "@/components/design-system";
import { AdminEventForm } from "@/components/events/admin-event-form";
import { Button } from "@/components/ui/button";
import { isAdminRole } from "@/lib/auth/roles";
import { bootstrapCurrentUserProfile } from "@/lib/auth/session";

export const metadata = { title: "Admin · New event" };

export default async function AdminNewEventPage() {
  const profile = await bootstrapCurrentUserProfile();
  if (!profile) redirect("/sign-in?next=/admin/events/new");
  if (!isAdminRole(profile.role)) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pt-12 pb-20 sm:px-6 lg:px-8">
        <PageHeader eyebrow="admin // access denied" title="Nice try, builder" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-12 pb-20 sm:px-6 lg:px-8">
      <Button asChild variant="ghost" size="sm" className="-ml-2 mb-6">
        <Link href="/admin/events">
          <ArrowLeft className="size-3.5" aria-hidden />
          All events
        </Link>
      </Button>
      <PageHeader
        eyebrow="admin // events // new"
        title="New event"
        description="Save as a draft first; publish when the details are final."
      />
      <div className="mt-8">
        <AdminEventForm />
      </div>
    </div>
  );
}
