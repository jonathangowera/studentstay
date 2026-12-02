/**
 * The proxy's session limits, with Supabase replaced by a fake updateSession and the real decision helpers.
 * No network and no database.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { ACTIVITY_COOKIE, readActivity, signActivity } from "@/lib/session/cookie";
import { DEFAULT_LIMITS } from "@/lib/session/limits";

vi.mock("server-only", () => ({}));

const SECRET = "proxy-test-secret-0123456789-0123456789";
const SID = "5f0c2a1e-1111-4222-8333-444444444444";
const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 11, 2, 10, 0, 0);
const SIGNED_IN = NOW - 2 * HOUR;

const config = { limits: DEFAULT_LIMITS, secret: SECRET as string | null, production: true };
vi.mock("@/server/session-config", () => ({ sessionConfig: () => config }));

type Fake = { signedIn: boolean; amr?: unknown; signOut: ReturnType<typeof vi.fn> };
const state: { fake: Fake | null } = { fake: null };

vi.mock("@/lib/supabase/proxy", () => ({
  updateSession: async (request: NextRequest) => {
    const fake = state.fake as Fake;
    let response = NextResponse.next({ request });
    fake.signOut.mockImplementation(async () => {
      response = NextResponse.next({ request });
      response.cookies.set("sb-demo-auth-token", "", { path: "/", maxAge: 0 });
    });
    return {
      response: () => response,
      signedIn: fake.signedIn,
      claims: fake.signedIn ? { sessionId: SID, amr: fake.amr ?? [{ method: "password", timestamp: SIGNED_IN / 1000 }] } : null,
      signOut: fake.signOut,
    };
  },
}));

import { proxy } from "./proxy";

function signedIn(amr?: unknown) {
  state.fake = { signedIn: true, amr, signOut: vi.fn() };
  return state.fake;
}
function signedOut() {
  state.fake = { signedIn: false, signOut: vi.fn() };
  return state.fake;
}

async function cookieFor(lastActivity: number, signedInAt = SIGNED_IN) {
  return signActivity({ signedInAt, lastActivity }, SID, SECRET);
}

function req(path: string, { cookie, method = "GET" }: { cookie?: string; method?: string } = {}) {
  const headers = new Headers();
  if (cookie) headers.set("cookie", `${ACTIVITY_COOKIE}=${cookie}; sb-demo-auth-token=abc`);
  return new NextRequest(new URL(path, "https://studentstay.example"), { method, headers });
}

const activityCookie = (res: Response) => (res as NextResponse).cookies.get(ACTIVITY_COOKIE);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  config.secret = SECRET;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.useRealTimers());

describe("signed-out visitors", () => {
  it("are untouched on public pages and get no activity cookie", async () => {
    const fake = signedOut();
    for (const path of ["/", "/listings/abc", "/sign-in"]) {
      const res = await proxy(req(path));
      expect(res.status).toBe(200);
      expect(activityCookie(res)).toBeUndefined();
    }
    expect(fake.signOut).not.toHaveBeenCalled();
  });

  it("still go to sign in from a role area, as before, with no reason", async () => {
    signedOut();
    const res = await proxy(req("/student"));
    expect(res.headers.get("location")).toBe("https://studentstay.example/sign-in?next=%2Fstudent");
    expect(activityCookie(res)).toBeUndefined();
  });

  it("is untouched even with a stale activity cookie left behind", async () => {
    const fake = signedOut();
    const res = await proxy(req("/listings", { cookie: await cookieFor(NOW - 5 * HOUR) }));
    expect(res.status).toBe(200);
    expect(fake.signOut).not.toHaveBeenCalled();
  });
});

describe("active sessions", () => {
  it("leave the cookie alone within a minute of the last rewrite", async () => {
    signedIn();
    const res = await proxy(req("/student", { cookie: await cookieFor(NOW - 30_000) }));
    expect(res.status).toBe(200);
    expect(activityCookie(res)).toBeUndefined();
  });

  it("rewrite the cookie after a minute, HTTP-only, Secure, Lax, lasting the maximum session length", async () => {
    signedIn();
    const res = await proxy(req("/student/applications", { cookie: await cookieFor(NOW - 5 * MIN) }));
    const c = activityCookie(res);
    expect(c).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 12 * 60 * 60 });
    expect(await readActivity(c?.value, SID, SECRET)).toEqual({ status: "ok", activity: { signedInAt: SIGNED_IN, lastActivity: NOW } });
  });

  it("start a fresh cookie for a valid session without one (saved e2e sessions, a deleted cookie)", async () => {
    const fake = signedIn();
    const res = await proxy(req("/owner"));
    expect(res.status).toBe(200);
    expect(fake.signOut).not.toHaveBeenCalled();
    expect(await readActivity(activityCookie(res)?.value, SID, SECRET)).toEqual({ status: "ok", activity: { signedInAt: SIGNED_IN, lastActivity: NOW } });
  });

  it("count on public pages too", async () => {
    signedIn();
    const res = await proxy(req("/listings", { cookie: await cookieFor(NOW - 2 * MIN) }));
    expect(activityCookie(res)?.value).toBeTruthy();
  });

  it("always rewrite on the Stay signed in ping", async () => {
    signedIn();
    const res = await proxy(req("/session/activity", { method: "POST", cookie: await cookieFor(NOW - 5_000) }));
    expect(res.status).toBe(200);
    expect(await readActivity(activityCookie(res)?.value, SID, SECRET)).toEqual({ status: "ok", activity: { signedInAt: SIGNED_IN, lastActivity: NOW } });
  });

  it("keep the cookie on the canonical listings redirect", async () => {
    signedIn();
    const res = await proxy(req("/listings?budget=0-1500", { cookie: await cookieFor(NOW - 2 * MIN) }));
    expect(res.headers.get("location")).toBe("https://studentstay.example/listings?max=1500");
    expect(activityCookie(res)?.value).toBeTruthy();
  });
});

describe("ended sessions", () => {
  async function expectEnded(res: Response, fake: Fake, location: string, status = 307) {
    expect(res.status).toBe(status);
    expect(res.headers.get("location")).toBe(`https://studentstay.example${location}`);
    expect(fake.signOut).toHaveBeenCalledTimes(1);
    expect(activityCookie(res)).toMatchObject({ value: "", maxAge: 0 });
    expect((res as NextResponse).cookies.get("sb-demo-auth-token")).toMatchObject({ value: "", maxAge: 0 });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  }

  it("go to sign in with reason=idle and the page they were on after 30 minutes idle", async () => {
    const fake = signedIn();
    const res = await proxy(req("/student/applications?tab=open", { cookie: await cookieFor(NOW - 31 * MIN) }));
    await expectEnded(res, fake, "/sign-in?reason=idle&next=%2Fstudent%2Fapplications%3Ftab%3Dopen");
  });

  it("go to sign in with reason=max after 12 hours, however active", async () => {
    const fake = signedIn([{ method: "password", timestamp: (NOW - 13 * HOUR) / 1000 }]);
    const res = await proxy(req("/owner", { cookie: await cookieFor(NOW - 10_000, NOW - 13 * HOUR) }));
    await expectEnded(res, fake, "/sign-in?reason=max&next=%2Fowner");
  });

  it("go to sign in with reason=max after 12 hours even when the cookie was deleted", async () => {
    const fake = signedIn([{ method: "password", timestamp: (NOW - 13 * HOUR) / 1000 }]);
    await expectEnded(await proxy(req("/owner")), fake, "/sign-in?reason=max&next=%2Fowner");
  });

  it("end on a public page too, and drop next for the home page", async () => {
    const fake = signedIn();
    await expectEnded(await proxy(req("/", { cookie: await cookieFor(NOW - 45 * MIN) })), fake, "/sign-in?reason=idle");
  });

  it("use 303 for a form or server action POST", async () => {
    const fake = signedIn();
    const res = await proxy(req("/student/profile", { method: "POST", cookie: await cookieFor(NOW - 31 * MIN) }));
    await expectEnded(res, fake, "/sign-in?reason=idle&next=%2Fstudent%2Fprofile", 303);
  });

  it("answer the ping with 401 and no redirect", async () => {
    const fake = signedIn();
    const res = await proxy(req("/session/activity", { method: "POST", cookie: await cookieFor(NOW - 31 * MIN) }));
    expect(res.status).toBe(401);
    expect(res.headers.get("location")).toBeNull();
    expect(fake.signOut).toHaveBeenCalledTimes(1);
    expect(activityCookie(res)).toMatchObject({ value: "", maxAge: 0 });
  });

  it("sign out a tampered cookie with reason=invalid", async () => {
    const fake = signedIn();
    const [v, hint, s, , sig] = (await cookieFor(NOW - 31 * MIN)).split(".");
    const forged = [v, hint, s, String(NOW), sig].join(".");
    await expectEnded(await proxy(req("/student", { cookie: forged })), fake, "/sign-in?reason=invalid&next=%2Fstudent");
  });

  it("sign everyone out with reason=invalid and log it when the production secret is missing, with no loop on /sign-in", async () => {
    config.secret = null;
    const fake = signedIn();
    await expectEnded(await proxy(req("/student", { cookie: await cookieFor(NOW - MIN) })), fake, "/sign-in?reason=invalid&next=%2Fstudent");
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("SESSION_SECRET is missing"));
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(SECRET);
    // The redirect target: now signed out, so /sign-in is served as it is.
    signedOut();
    const page = await proxy(req("/sign-in?reason=invalid&next=%2Fstudent"));
    expect(page.status).toBe(200);
  });

  it("does not loop when a signed-in person with an ended session opens /sign-in", async () => {
    const fake = signedIn();
    await expectEnded(await proxy(req("/sign-in?next=%2Fowner", { cookie: await cookieFor(NOW - 40 * MIN) })), fake, "/sign-in?reason=idle");
  });
});
