import type { Metadata } from "next";
import { AnnouncementsPage } from "@/components/announcements/AnnouncementsPage";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Announcements" };

export default async function Announcements() {
  const session = await requireRole("university_admin", "/admin/announcements");
  return <AnnouncementsPage session={session} intro="Send a message to everyone at your institution, its students or administrators, or the tenants of a hostel or partnered property." />;
}
