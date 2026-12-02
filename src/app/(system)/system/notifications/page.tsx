import type { Metadata } from "next";
import { NotificationsPage } from "@/components/notifications/NotificationsPage";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Notifications" };

export default async function Notifications({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireRole("system_admin", "/system/notifications");
  return <NotificationsPage session={session} basePath="/system/notifications" sp={await searchParams} />;
}
