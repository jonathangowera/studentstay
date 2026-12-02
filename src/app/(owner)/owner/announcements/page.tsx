import type { Metadata } from "next";
import { AnnouncementsPage } from "@/components/announcements/AnnouncementsPage";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Announcements" };

export default async function Announcements() {
  const session = await requireRole("owner", "/owner/announcements");
  return <AnnouncementsPage session={session} intro="Send a message to the students who have a reserved or occupied booking at one of your properties." noTargetText="Add a property first. Announcements go to the tenants of a property." />;
}
