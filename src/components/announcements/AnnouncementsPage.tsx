import { unstable_rethrow } from "next/navigation";
import { ErrorNotice } from "@/components/ui/Callout";
import { audienceOptions, roleOptions } from "@/lib/announcements/audience";
import { reportError } from "@/lib/errors";
import { formatDateTimeCAT } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { announcementTargets, myAnnouncements, type AnnouncementItem, type Targets } from "@/server/announcements";
import type { Session } from "@/server/session";
import { AnnouncementsView } from "./AnnouncementsView";

/** Server part shared by /owner, /admin and /system announcements. The page has already called requireRole. */
export async function AnnouncementsPage({ session, intro, noTargetText }: { session: Session; intro: string; noTargetText?: string }) {
  let targets: Targets = { institutions: [], listings: [], senderInstitutionCode: null };
  let items: AnnouncementItem[] = [];
  let errorRef: string | null = null;
  try {
    const supabase = await createClient();
    targets = await announcementTargets(supabase, { role: session.role, userId: session.userId, institutionId: session.profile.institution_id });
    items = await myAnnouncements(supabase, session.userId, targets);
  } catch (err) {
    unstable_rethrow(err);
    errorRef = reportError("load announcements", err).reference;
  }
  const audiences = audienceOptions(session.role).filter((a) => (a === "institution" ? targets.institutions.length > 0 : true));
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Announcements</h1>
          <p className="sub">{intro}</p>
        </div>
      </div>
      {errorRef ? <ErrorNotice message="We could not load announcements just now. Please try again." reference={errorRef} /> : null}
      {!errorRef ? (
        <AnnouncementsView
          audiences={audiences}
          roles={roleOptions(session.role)}
          institutions={targets.institutions}
          listings={targets.listings}
          senderInstitutionCode={targets.senderInstitutionCode}
          noTargetText={noTargetText}
          items={items.map((a) => ({
            id: a.id,
            title: a.title,
            body: a.body,
            audienceText: a.audienceText,
            sentText: a.sentAt ? `Sent ${formatDateTimeCAT(a.sentAt)}` : null,
            recipientCount: a.recipientCount,
            createdText: formatDateTimeCAT(a.createdAt),
          }))}
        />
      ) : null}
    </div>
  );
}
