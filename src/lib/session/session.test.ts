import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LIMITS, readLimits } from "./limits";
import { readActivity, sessionHint, signActivity } from "./cookie";
import { authTimeFromAmr, decide, endReason, type DecideInput } from "./decide";
import { END_MESSAGES, endedSignInUrl, isEndReason } from "./messages";

vi.mock("server-only", () => ({}));
import { buildSessionConfig } from "@/server/session-config";

const SECRET = "test-secret-0123456789-0123456789-abcdef";
const SID = "5f0c2a1e-1111-4222-8333-444444444444";
const OTHER_SID = "9a9a9a9a-1111-4222-8333-444444444444";
const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 11, 2, 10, 0, 0);

describe("readLimits", () => {
  it("uses 30 minutes and 12 hours when nothing is set", () => {
    expect(readLimits({})).toEqual({ limits: { idleMs: 30 * MIN, maxMs: 12 * HOUR }, warnings: [] });
    expect(readLimits({ SESSION_IDLE_MINUTES: " ", SESSION_MAX_HOURS: "" }).warnings).toEqual([]);
  });

  it("accepts whole numbers in range", () => {
    expect(readLimits({ SESSION_IDLE_MINUTES: "15", SESSION_MAX_HOURS: "8" }).limits).toEqual({ idleMs: 15 * MIN, maxMs: 8 * HOUR });
    expect(readLimits({ SESSION_IDLE_MINUTES: " 5 ", SESSION_MAX_HOURS: "24" }).limits).toEqual({ idleMs: 5 * MIN, maxMs: 24 * HOUR });
  });

  it.each(["abc", "1.5", "-10", "4", "241", "0", "1e3", "30m", "99999"])("falls back to 30 minutes for SESSION_IDLE_MINUTES=%s with a warning", (v) => {
    const r = readLimits({ SESSION_IDLE_MINUTES: v });
    expect(r.limits.idleMs).toBe(30 * MIN);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain("SESSION_IDLE_MINUTES");
    expect(r.warnings[0]).not.toContain(`=${v}`);
  });

  it.each(["0", "25", "2.5", "twelve"])("falls back to 12 hours for SESSION_MAX_HOURS=%s with a warning", (v) => {
    const r = readLimits({ SESSION_MAX_HOURS: v });
    expect(r.limits.maxMs).toBe(12 * HOUR);
    expect(r.warnings[0]).toContain("SESSION_MAX_HOURS");
  });

  it("keeps the idle limit shorter than the maximum", () => {
    const r = readLimits({ SESSION_IDLE_MINUTES: "120", SESSION_MAX_HOURS: "1" });
    expect(r.limits).toEqual({ idleMs: 30 * MIN, maxMs: 1 * HOUR });
    expect(r.warnings).toHaveLength(1);
  });
});

describe("buildSessionConfig", () => {
  it("rejects sessions in production when SESSION_SECRET is missing or short, and never logs the value", () => {
    const log = vi.fn();
    expect(buildSessionConfig({ NODE_ENV: "production" }, log).secret).toBeNull();
    const short = "short-secret-value";
    expect(buildSessionConfig({ NODE_ENV: "production", SESSION_SECRET: short }, log).secret).toBeNull();
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls.flat().join(" ")).not.toContain(short);
    expect(log.mock.calls[0][0]).toContain("will be rejected");
  });

  it("uses the secret when it is long enough, without logging it", () => {
    const log = vi.fn();
    const c = buildSessionConfig({ NODE_ENV: "production", SESSION_SECRET: SECRET }, log);
    expect(c).toEqual({ limits: DEFAULT_LIMITS, secret: SECRET, production: true });
    expect(log).not.toHaveBeenCalled();
  });

  it("uses a fixed development value outside production, with a warning", () => {
    const log = vi.fn();
    const c = buildSessionConfig({ NODE_ENV: "development" }, log);
    expect(c.secret).toMatch(/development/);
    expect(c.production).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toContain("development value");
  });

  it("logs bad limits", () => {
    const log = vi.fn();
    buildSessionConfig({ NODE_ENV: "development", SESSION_SECRET: SECRET, SESSION_MAX_HOURS: "100" }, log);
    expect(log.mock.calls[0][0]).toContain("SESSION_MAX_HOURS");
  });
});

describe("activity cookie", () => {
  const activity = { signedInAt: NOW - HOUR, lastActivity: NOW - MIN };

  it("round-trips a signed value", async () => {
    const value = await signActivity(activity, SID, SECRET);
    expect(value).toMatch(new RegExp(`^v1\\.${sessionHint(SID)}\\.\\d+\\.\\d+\\.[A-Za-z0-9_-]{43}$`));
    expect(value).not.toContain(SECRET);
    expect(await readActivity(value, SID, SECRET)).toEqual({ status: "ok", activity });
  });

  it("treats a changed time, signature or session id as tampered", async () => {
    const value = await signActivity(activity, SID, SECRET);
    const [v, hint, s, , sig] = value.split(".");
    expect(await readActivity([v, hint, s, String(NOW), sig].join("."), SID, SECRET)).toEqual({ status: "invalid" });
    expect(await readActivity([v, hint, s, String(activity.lastActivity), sig.slice(0, -2) + "AA"].join("."), SID, SECRET)).toEqual({ status: "invalid" });
    expect(await readActivity([v, hint, s, "abc", sig].join("."), SID, SECRET)).toEqual({ status: "invalid" });
    expect(await readActivity([v, hint, s, String(activity.lastActivity), "short"].join("."), SID, SECRET)).toEqual({ status: "invalid" });
    // Same 8-character hint, different session id.
    expect(await readActivity(value, SID.slice(0, 9) + "9999-4222-8333-444444444444", SECRET)).toEqual({ status: "invalid" });
    expect(await readActivity(value, SID, "another-secret-0123456789-0123456789")).toEqual({ status: "invalid" });
  });

  it("is invalid with no secret to check it", async () => {
    const value = await signActivity(activity, SID, SECRET);
    expect(await readActivity(value, SID, null)).toEqual({ status: "invalid" });
  });

  it("treats no cookie, another session's cookie or another format as missing", async () => {
    expect(await readActivity(undefined, SID, SECRET)).toEqual({ status: "missing" });
    expect(await readActivity("", SID, SECRET)).toEqual({ status: "missing" });
    expect(await readActivity("garbage", SID, SECRET)).toEqual({ status: "missing" });
    expect(await readActivity("v0.a.b.c.d", SID, SECRET)).toEqual({ status: "missing" });
    expect(await readActivity(await signActivity(activity, OTHER_SID, SECRET), SID, SECRET)).toEqual({ status: "missing" });
  });
});

describe("decide", () => {
  const base = (over: Partial<DecideInput> = {}): DecideInput => ({
    now: NOW,
    limits: DEFAULT_LIMITS,
    cookie: { status: "ok", activity: { signedInAt: NOW - HOUR, lastActivity: NOW - 10_000 } },
    authAt: NOW - HOUR,
    secretOk: true,
    ...over,
  });
  const ok = (signedInAt: number, lastActivity: number) => ({ status: "ok" as const, activity: { signedInAt, lastActivity } });

  it("is ok within a minute of the last rewrite, and refreshes after a minute", () => {
    expect(decide(base())).toEqual({ outcome: "ok" });
    expect(decide(base({ cookie: ok(NOW - HOUR, NOW - MIN) }))).toEqual({ outcome: "refresh", activity: { signedInAt: NOW - HOUR, lastActivity: NOW } });
  });

  it("refreshes at once when forced (Stay signed in)", () => {
    expect(decide(base({ force: true }))).toEqual({ outcome: "refresh", activity: { signedInAt: NOW - HOUR, lastActivity: NOW } });
  });

  it("signs out after 30 minutes idle, not at exactly 30", () => {
    expect(decide(base({ cookie: ok(NOW - HOUR, NOW - 30 * MIN) })).outcome).toBe("refresh");
    expect(decide(base({ cookie: ok(NOW - HOUR, NOW - 30 * MIN - 1) }))).toEqual({ outcome: "idle" });
    expect(decide(base({ cookie: ok(NOW - HOUR, NOW - 31 * MIN), force: true }))).toEqual({ outcome: "idle" });
  });

  it("signs out after 12 hours whatever the activity", () => {
    expect(decide(base({ authAt: NOW - 12 * HOUR - 1, cookie: ok(NOW - 12 * HOUR - 1, NOW - 1000) }))).toEqual({ outcome: "max" });
    expect(decide(base({ authAt: NOW - 12 * HOUR, cookie: ok(NOW - 12 * HOUR, NOW - 1000) })).outcome).toBe("ok");
  });

  it("takes the sign-in time from the token, not from a cookie that claims a later one", () => {
    expect(decide(base({ authAt: NOW - 13 * HOUR, cookie: ok(NOW - MIN, NOW - 1000) }))).toEqual({ outcome: "max" });
  });

  it("uses the cookie's sign-in time when the token has none", () => {
    expect(decide(base({ authAt: null, cookie: ok(NOW - 13 * HOUR, NOW - 1000) }))).toEqual({ outcome: "max" });
    expect(decide(base({ authAt: null, cookie: ok(NOW - 2 * HOUR, NOW - 2 * MIN) }))).toEqual({
      outcome: "refresh",
      activity: { signedInAt: NOW - 2 * HOUR, lastActivity: NOW },
    });
  });

  it("starts a fresh cookie for a valid session with none, keeping the token's sign-in time", () => {
    expect(decide(base({ cookie: { status: "missing" } }))).toEqual({ outcome: "refresh", activity: { signedInAt: NOW - HOUR, lastActivity: NOW } });
    expect(decide(base({ cookie: { status: "missing" }, authAt: null }))).toEqual({ outcome: "refresh", activity: { signedInAt: NOW, lastActivity: NOW } });
  });

  it("does not let a deleted cookie extend the 12 hours", () => {
    expect(decide(base({ cookie: { status: "missing" }, authAt: NOW - 13 * HOUR }))).toEqual({ outcome: "max" });
  });

  it("rejects a tampered cookie", () => {
    expect(decide(base({ cookie: { status: "invalid" } }))).toEqual({ outcome: "invalid", why: "tampered" });
    expect(decide(base({ authAt: null, cookie: ok(NOW - MIN, NOW - 10 * MIN) }))).toEqual({ outcome: "invalid", why: "tampered" });
  });

  it("allows up to a minute of clock skew and rejects times further in the future", () => {
    expect(decide(base({ cookie: ok(NOW - HOUR, NOW + 59_000) })).outcome).toBe("ok");
    expect(decide(base({ cookie: ok(NOW - HOUR, NOW + MIN) })).outcome).toBe("ok");
    expect(decide(base({ cookie: ok(NOW - HOUR, NOW + MIN + 1) }))).toEqual({ outcome: "invalid", why: "future" });
    expect(decide(base({ authAt: NOW + 30_000, cookie: ok(NOW + 30_000, NOW + 30_000) })).outcome).toBe("ok");
    expect(decide(base({ authAt: NOW + 2 * MIN }))).toEqual({ outcome: "invalid", why: "future" });
    expect(decide(base({ authAt: null, cookie: ok(NOW + 5 * MIN, NOW + 5 * MIN) }))).toEqual({ outcome: "invalid", why: "future" });
  });

  it("rejects every session when the production secret is missing", () => {
    expect(decide(base({ secretOk: false }))).toEqual({ outcome: "invalid", why: "no-secret" });
    expect(decide(base({ secretOk: false, cookie: { status: "missing" } }))).toEqual({ outcome: "invalid", why: "no-secret" });
  });

  it("maps outcomes to sign-in reasons", () => {
    expect(endReason({ outcome: "idle" })).toBe("idle");
    expect(endReason({ outcome: "max" })).toBe("max");
    expect(endReason({ outcome: "invalid", why: "tampered" })).toBe("invalid");
    expect(endReason({ outcome: "ok" })).toBeNull();
  });
});

describe("authTimeFromAmr", () => {
  it("takes the earliest timestamp in ms", () => {
    expect(
      authTimeFromAmr([
        { method: "totp", timestamp: 1_800_000_100 },
        { method: "password", timestamp: 1_800_000_000 },
      ]),
    ).toBe(1_800_000_000_000);
  });
  it("is null for the string format, junk or nothing", () => {
    expect(authTimeFromAmr(["password"])).toBeNull();
    expect(authTimeFromAmr([{ method: "password" }])).toBeNull();
    expect(authTimeFromAmr([{ method: "password", timestamp: "x" }])).toBeNull();
    expect(authTimeFromAmr(undefined)).toBeNull();
    expect(authTimeFromAmr([])).toBeNull();
  });
});

describe("sign-in messages", () => {
  it("builds the sign-in address with the reason and a safe next", () => {
    expect(endedSignInUrl("idle", "/student/applications?tab=open")).toBe("/sign-in?reason=idle&next=%2Fstudent%2Fapplications%3Ftab%3Dopen");
    expect(endedSignInUrl("max", "/owner")).toBe("/sign-in?reason=max&next=%2Fowner");
    expect(endedSignInUrl("idle", "/")).toBe("/sign-in?reason=idle");
    expect(endedSignInUrl("idle", "//evil.example")).toBe("/sign-in?reason=idle");
    expect(endedSignInUrl("idle", "/sign-in?next=%2Fowner")).toBe("/sign-in?reason=idle");
    expect(endedSignInUrl("idle", "/session/activity")).toBe("/sign-in?reason=idle");
    expect(endedSignInUrl("invalid", null)).toBe("/sign-in?reason=invalid");
  });

  it("has plain messages", () => {
    expect(END_MESSAGES.idle).toBe("You were signed out because you were inactive.");
    expect(END_MESSAGES.max).toBe("Your session ended. Please sign in again.");
    expect(END_MESSAGES.invalid).toBe("Please sign in again.");
    expect(isEndReason("idle")).toBe(true);
    expect(isEndReason("other")).toBe(false);
  });
});
