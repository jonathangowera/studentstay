/**
 * The warning dialog's markup (rendered on the server, closed), and the action it calls at zero. The timing itself
 * is tested in src/lib/session/timer.test.ts; the dialog in a real browser in e2e/session.spec.ts.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { fakeSupabase, redirectTarget } from "@/test/fake-supabase";

vi.mock("server-only", () => ({}));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { SessionWarning } from "./SessionWarning";
import { endIdleSession } from "@/app/actions/sign-out";

describe("SessionWarning markup", () => {
  const html = renderToStaticMarkup(createElement(SessionWarning, { idleMs: 30 * 60_000 }));

  it("is a closed native dialog with a heading, an explanation and the idle time", () => {
    expect(html).toMatch(/^<dialog [^>]*aria-labelledby="sw-h"/);
    expect(html).not.toMatch(/<dialog[^>]* open/);
    expect(html).toContain('<h2 id="sw-h">You will be signed out soon</h2>');
    expect(html).toContain("after 30 minutes without activity");
    expect(html).toContain('closedby="none"');
  });

  it("has the countdown in a live region and the two buttons", () => {
    expect(html).toMatch(/role="status" aria-live="polite" aria-atomic="true"/);
    expect(html).toMatch(/role="timer"/);
    expect(html).toContain("<span>Stay signed in</span>");
    expect(html).toMatch(/<form[^>]*>[\s\S]*<span>Sign out now<\/span>[\s\S]*<\/form>/);
  });

  it("uses no forbidden words or em dashes", () => {
    expect(html).not.toMatch(/\b(safe|secure|legal|guaranteed|genuine)\b/i);
    expect(html).not.toContain("—");
  });
});

describe("endIdleSession", () => {
  it("signs out this browser only and goes to /sign-in?reason=idle with the page", async () => {
    const fake = fakeSupabase("student");
    const signOut = vi.fn(async () => ({ error: null }));
    (fake.client as { auth: Record<string, unknown> }).auth.signOut = signOut;
    current.client = fake.client;
    expect(redirectTarget(await endIdleSession("/student/applications?tab=open").catch((e: unknown) => e))).toBe(
      "/sign-in?reason=idle&next=%2Fstudent%2Fapplications%3Ftab%3Dopen",
    );
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("drops an unsafe next", async () => {
    const fake = fakeSupabase("student");
    (fake.client as { auth: Record<string, unknown> }).auth.signOut = async () => ({ error: null });
    current.client = fake.client;
    expect(redirectTarget(await endIdleSession("https://evil.example/x").catch((e: unknown) => e))).toBe("/sign-in?reason=idle");
  });
});
