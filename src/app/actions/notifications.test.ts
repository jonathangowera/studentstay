import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, formOf, redirectTarget } from "@/test/fake-supabase";
import { ROLES, ROLE_HOME, type Role } from "@/lib/auth/roles";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { markAllNotificationsRead, markNotificationRead } from "./notifications";
import { NotificationList } from "@/components/applications/NotificationList";

const N = "33333333-3333-4333-8333-333333333333";

function signIn(role: Role | null) {
  const fake = fakeSupabase(role, () => undefined);
  current.client = fake.client;
  return fake;
}

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("mark as read", () => {
  it("sends a signed-out visitor to sign in before any data is read", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await markNotificationRead(formOf({ id: N, returnTo: "/owner/notifications" })).catch((e) => e))).toBe(
      "/sign-in?next=%2Fowner%2Fnotifications",
    );
    expect(fake.dataCalls()).toEqual([]);
  });

  it.each(ROLES)("lets a %s mark only their own notification, and returns to their own page", async (role) => {
    const fake = signIn(role);
    const home = ROLE_HOME[role];
    expect(redirectTarget(await markNotificationRead(formOf({ id: N, returnTo: `${home}/notifications?show=unread` })).catch((e) => e))).toBe(
      `${home}/notifications?show=unread`,
    );
    const u = fake.calls.find((c) => c.op === "update");
    expect(u?.table).toBe("notifications");
    expect(Object.keys(u?.payload as object)).toEqual(["read_at"]);
    expect(u?.filters).toEqual([`eq:"id","${N}"`, `eq:"recipient_id","${USER_ID}"`, `is:"read_at",null`]);
  });

  it("never returns to another role's page", async () => {
    signIn("technician");
    expect(redirectTarget(await markAllNotificationsRead(formOf({ returnTo: "/student/notifications" })).catch((e) => e))).toBe("/technician/notifications");
    signIn("owner");
    expect(redirectTarget(await markAllNotificationsRead(formOf({ returnTo: "https://example.test" })).catch((e) => e))).toBe("/owner/notifications");
  });

  it("marks all of the person's own unread notifications", async () => {
    const fake = signIn("university_admin");
    await markAllNotificationsRead(formOf({ returnTo: "/admin/notifications" })).catch((e) => e);
    expect(fake.calls.find((c) => c.op === "update")?.filters).toEqual([`eq:"recipient_id","${USER_ID}"`, `is:"read_at",null`]);
  });
});

/** All hrefs in an element tree (components are not rendered: their props are read). */
function hrefs(node: ReactNode, out: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((n) => hrefs(n, out));
  else if (isValidElement(node)) {
    const p = node.props as { href?: unknown; children?: ReactNode };
    if (typeof p.href === "string") out.push(p.href);
    hrefs(p.children, out);
  }
  return out;
}

describe("NotificationList", () => {
  const base = { id: N, title: "Water off", body: "Line one\nLine two", read_at: null, created_at: "2026-12-02T08:00:00Z" };

  it("shows an announcement without a link, even if the row has one", () => {
    const tree = NotificationList({ items: [{ ...base, kind: "announcement", link: "/student/applications" }], returnTo: "/owner/notifications" });
    expect(hrefs(tree)).toEqual([]);
  });

  it("keeps the link on other notifications", () => {
    const tree = NotificationList({ items: [{ ...base, kind: "application", link: "/applications/APP-2026-0412" }], returnTo: "/student/notifications" });
    expect(hrefs(tree)).toEqual(["/student/applications/APP-2026-0412"]);
  });
});
