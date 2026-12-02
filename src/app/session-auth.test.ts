/**
 * The session limits around signing in and out: the sign-in page's messages, a fresh activity cookie at sign-in,
 * and the cookie deleted on sign-out. Fake Supabase client and a fake cookie jar; no network.
 */
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, formOf, redirectTarget } from "@/test/fake-supabase";
import { ACTIVITY_COOKIE, readActivity } from "@/lib/session/cookie";

vi.mock("server-only", () => ({}));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));
vi.mock("@/server/origin", () => ({ siteOrigin: async () => "https://studentstay.example" }));

type Set = { name: string; value: string; options: Record<string, unknown> };
const jar: { sets: Set[] } = { sets: [] };
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [],
    get: () => undefined,
    set: (name: string, value: string, options: Record<string, unknown>) => jar.sets.push({ name, value, options }),
  }),
}));

import SignInPage from "./(public)/sign-in/page";
import { signIn, signUp } from "./(public)/auth-actions";
import { endIdleSession, signOut } from "./actions/sign-out";
import { resetSessionConfigForTests } from "@/server/session-config";

const SECRET = "auth-test-secret-0123456789-0123456789";
const SID = "5f0c2a1e-1111-4222-8333-444444444444";
const SIGNED_IN_S = 1_800_000_000;

/** A signed-out visitor who can sign in, with Supabase's token claims for the new session. */
function client(role: "student" | null) {
  const fake = fakeSupabase(role);
  const auth = (fake.client as { auth: Record<string, unknown> }).auth;
  auth.signInWithPassword = vi.fn(async () => ({ data: { user: { id: USER_ID }, session: { access_token: "token" } }, error: null }));
  auth.signUp = vi.fn(async () => ({ data: { user: { id: USER_ID }, session: { access_token: "token" } }, error: null }));
  auth.signOut = vi.fn(async () => ({ error: null }));
  const plainClaims = auth.getClaims as () => Promise<unknown>;
  auth.getClaims = vi.fn(async (jwt?: string) =>
    jwt === "token"
      ? { data: { claims: { sub: USER_ID, session_id: SID, amr: [{ method: "password", timestamp: SIGNED_IN_S }] } }, error: null }
      : plainClaims(),
  );
  current.client = fake.client;
  return { fake, auth: auth as Record<string, ReturnType<typeof vi.fn>> };
}

function noticeOf(page: unknown): Record<string, unknown> | null {
  const notice = (page as ReactElement<{ notice: ReactNode }>).props.notice;
  return isValidElement(notice) ? (notice.props as Record<string, unknown>) : null;
}
const open = async (params: Record<string, string>) => SignInPage({ params: Promise.resolve({}), searchParams: Promise.resolve(params) } as never);

beforeEach(() => {
  jar.sets = [];
  vi.stubEnv("SESSION_SECRET", SECRET);
  resetSessionConfigForTests();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  resetSessionConfigForTests();
});

describe("sign-in page messages", () => {
  it.each([
    ["idle", "You were signed out because you were inactive."],
    ["max", "Your session ended. Please sign in again."],
    ["invalid", "Please sign in again."],
  ])("shows a plain message for reason=%s and keeps next", async (reason, title) => {
    client(null);
    const page = await open({ reason, next: "/student/applications" });
    expect(noticeOf(page)).toMatchObject({ title, role: "status" });
    expect((page as ReactElement<{ next: string }>).props.next).toBe("/student/applications");
  });

  it("ignores an unknown reason", async () => {
    client(null);
    expect(noticeOf(await open({ reason: "other" }))).toBeNull();
  });

  it("drops an unsafe next", async () => {
    client(null);
    const page = await open({ reason: "idle", next: "//evil.example" });
    expect((page as ReactElement<{ next: string | null }>).props.next).toBeNull();
  });
});

describe("a fresh activity cookie at sign-in", () => {
  it("is set after a successful sign-in, from the new session's sign-in time", async () => {
    const { auth } = client("student");
    const before = Date.now();
    const target = redirectTarget(await signIn({ status: "idle" }, formOf({ email: "demo@example.com", password: "x", next: "/student" })).catch((e) => e));
    expect(target).toBe("/student");
    expect(auth.getClaims).toHaveBeenCalledWith("token");
    const set = jar.sets.find((c) => c.name === ACTIVITY_COOKIE);
    expect(set?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 12 * 60 * 60 });
    const read = await readActivity(set?.value, SID, SECRET);
    expect(read.status).toBe("ok");
    if (read.status === "ok") {
      expect(read.activity.signedInAt).toBe(SIGNED_IN_S * 1000);
      expect(read.activity.lastActivity).toBeGreaterThanOrEqual(before);
    }
  });

  it("is not set when sign-in fails", async () => {
    const { auth } = client(null);
    auth.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { status: 400, message: "Invalid login" } });
    const state = await signIn({ status: "idle" }, formOf({ email: "demo@example.com", password: "x" }));
    expect(state.status).toBe("error");
    expect(jar.sets).toEqual([]);
  });

  it("is not set in production without SESSION_SECRET, and sign-in still finishes", async () => {
    vi.stubEnv("SESSION_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    resetSessionConfigForTests();
    client("student");
    const target = redirectTarget(await signIn({ status: "idle" }, formOf({ email: "demo@example.com", password: "x" })).catch((e) => e));
    expect(target).toBe("/student");
    expect(jar.sets).toEqual([]);
  });

  it("is set after a sign-up that signs the person in at once", async () => {
    client("student");
    await signUp(
      { status: "idle" },
      formOf({ role: "student", full_name: "Demo Person", email: "demo@example.com", password: "Demo-pass-2026!", confirm: "Demo-pass-2026!" }),
    ).catch((e) => e);
    expect(jar.sets.filter((c) => c.name === ACTIVITY_COOKIE)).toHaveLength(1);
  });
});

describe("sign out deletes the activity cookie", () => {
  it("on Sign out", async () => {
    const { auth } = client("student");
    expect(redirectTarget(await signOut().catch((e) => e))).toBe("/sign-in?signed_out=1");
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(jar.sets).toEqual([{ name: ACTIVITY_COOKIE, value: "", options: expect.objectContaining({ maxAge: 0, path: "/", httpOnly: true }) }]);
  });

  it("when the idle limit runs out in the browser", async () => {
    client("student");
    expect(redirectTarget(await endIdleSession("/owner").catch((e) => e))).toBe("/sign-in?reason=idle&next=%2Fowner");
    expect(jar.sets).toEqual([{ name: ACTIVITY_COOKIE, value: "", options: expect.objectContaining({ maxAge: 0 }) }]);
  });
});
