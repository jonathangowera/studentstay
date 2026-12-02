import type { Metadata } from "next";
import { NotificationsPage } from "@/components/notifications/NotificationsPage";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Notifications" };

export default async function Notifications({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireRole("technician", "/technician/notifications");
  return <NotificationsPage session={session} basePath="/technician/notifications" sp={await searchParams} />;
}
