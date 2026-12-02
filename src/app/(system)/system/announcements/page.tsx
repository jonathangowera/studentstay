import type { Metadata } from "next";
import { AnnouncementsPage } from "@/components/announcements/AnnouncementsPage";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Announcements" };

export default async function Announcements() {
  const session = await requireRole("system_admin", "/system/announcements");
  return <AnnouncementsPage session={session} intro="Send a message to everyone, an institution, a role or the tenants of a property." />;
}
