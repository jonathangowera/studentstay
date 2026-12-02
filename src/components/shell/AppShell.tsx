import { unstable_rethrow } from "next/navigation";
import { ROLE_HOME, ROLE_LABEL, type Role } from "@/lib/auth/roles";
import { NAV } from "@/lib/nav";
import { getSession } from "@/server/session";
import { createClient } from "@/lib/supabase/server";
import { reportError } from "@/lib/errors";
import { unreadCount } from "@/server/applications";
import { Brand } from "./Brand";
import { NavLinks } from "./NavLinks";
import { SignOutButton } from "./SignOutButton";
import { SessionWarning } from "@/components/session/SessionWarning";
import { sessionConfig } from "@/server/session-config";

/**
 * Header and frame for a role area. Display only: every page under it calls requireRole itself,
 * because layouts do not re-run on client-side navigation.
 */
export async function AppShell({ area, children }: { area: Role; children: React.ReactNode }) {
  const session = await getSession();
  const showNav = session?.role === area;
  let items = NAV[area];
  const notificationsHref = `${ROLE_HOME[area]}/notifications`;
  if (showNav && session && items.some((i) => i.href === notificationsHref)) {
    // The unread count in the navigation. A failure here never breaks the page.
    let unread = 0;
    try {
      unread = await unreadCount(await createClient(), session.userId);
    } catch (err) {
      unstable_rethrow(err);
      reportError("load unread count", err);
    }
    items = items.map((i) => (i.href === notificationsHref ? { ...i, count: unread } : i));
  }
  return (
    <>
      <header className="sh">
        <div className="wrap sh-in">
          <Brand href={ROLE_HOME[area]} />
          {showNav ? <NavLinks items={items} label="Main" /> : null}
          <span className="sp" />
          {session ? (
            <>
              <div className="who">
                <b>{session.profile.full_name || session.email}</b>
                <small>{ROLE_LABEL[session.role]}</small>
              </div>
              <SignOutButton />
            </>
          ) : null}
        </div>
      </header>
      <main id="main" className="wrap main">
        {children}
      </main>
      {session ? <SessionWarning idleMs={sessionConfig().limits.idleMs} /> : null}
    </>
  );
}
