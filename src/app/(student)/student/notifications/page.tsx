import type { Metadata } from "next";
import { NotificationsPage } from "@/components/notifications/NotificationsPage";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Notifications" };

/** The student page, unchanged in what it shows. It now renders the shared notifications page with its own wording. */
export default async function StudentNotifications({ searchParams }: PageProps<"/student/notifications">) {
  const session = await requireRole("student", "/student/notifications");
  return (
    <NotificationsPage
      session={session}
      basePath="/student/notifications"
      sp={await searchParams}
      emptyAll="When something changes on an application, it appears here."
      emptyUnread="New updates about your applications will appear here."
    />
  );
}
