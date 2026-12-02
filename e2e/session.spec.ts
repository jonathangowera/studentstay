import AxeBuilder from "@axe-core/playwright";
import type { BrowserContext, Page } from "@playwright/test";
import { ACCOUNTS, PASSWORD } from "./env";
import { expect, test } from "./fixtures";
import { CAN_SIGN, NO_SECRET_MESSAGE, activityCookie, forgedCookie, setActivityCookie, signedIdleCookie } from "./session-cookie";

/**
 * Session limits (30 minutes idle, 12 hours at most). Runs only in the "session" project (npm run e2e:session), so
 * the normal suite is not slowed down.
 *
 * Every test signs in through the form in its own browser context and never uses the saved sessions in e2e/.auth:
 * these tests end their session, and only that one (scope "local"). Nothing presses "Sign out now", which signs the
 * account out everywhere. No data changes. The warning uses Playwright's fake clock in the browser only; the server
 * keeps its real limits.
 */
const account = ACCOUNTS.student;
const baseURL = process.env.E2E_BASE_URL || "http://localhost:3000";
// Secure on https and in a production build (the local e2e server is npm run build && npm run start).
const EXPECT_SECURE = baseURL.startsWith("https:") || process.env.E2E_DEV !== "1";
const MIN = 60_000;

async function signIn(page: Page, path = account.home) {
  await page.goto(`/sign-in?next=${encodeURIComponent(path)}`);
  const form = page.getByRole("region", { name: "Sign in" });
  await form.getByLabel("Email", { exact: true }).fill(account.email);
  await form.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await form.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === path);
}

async function expectSignedOut(context: BrowserContext, page: Page) {
  expect(await activityCookie(context), "the activity cookie is deleted").toBeUndefined();
  await page.goto(account.home);
  await expect(page, "the Supabase session really ended").toHaveURL((url) => url.pathname === "/sign-in" && !url.searchParams.has("reason"));
}

test.describe("session limits", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("signing in sets the activity cookie: HTTP-only, Lax, Secure where it should be, lasting 12 hours", async ({ page, context }) => {
    await signIn(page);
    const cookie = await activityCookie(context);
    expect(cookie, "ss_activity is set after sign-in").toBeDefined();
    expect(cookie!.httpOnly).toBe(true);
    expect(cookie!.sameSite).toBe("Lax");
    expect(cookie!.secure).toBe(EXPECT_SECURE);
    expect(cookie!.path).toBe("/");
    expect(cookie!.value).toMatch(/^v1\.[0-9a-f]{8}\.\d+\.\d+\.[A-Za-z0-9_-]{43}$/);
    // Not a browser-session cookie (expires -1): it outlives closing the browser.
    const hoursLeft = (cookie!.expires * 1000 - Date.now()) / 3_600_000;
    expect(hoursLeft).toBeGreaterThan(11.9);
    expect(hoursLeft).toBeLessThanOrEqual(12.01);
    expect(await page.evaluate(() => document.cookie)).not.toContain("ss_activity");
  });

  test("a request after 31 minutes idle goes to /sign-in?reason=idle with the page, and the session ends", async ({ page, context }) => {
    test.skip(!CAN_SIGN, NO_SECRET_MESSAGE);
    await signIn(page);
    await setActivityCookie(context, await signedIdleCookie(context, 31 * MIN));
    await page.goto("/student/applications");
    await expect(page).toHaveURL((url) => url.pathname === "/sign-in" && url.search === "?reason=idle&next=%2Fstudent%2Fapplications");
    await expect(page.getByText("You were signed out because you were inactive.")).toBeVisible();
    await expectSignedOut(context, page);
  });

  test("a tampered cookie signs the person out with a plain message", async ({ page, context }) => {
    await signIn(page);
    await setActivityCookie(context, await forgedCookie(context));
    await page.goto("/student");
    await expect(page).toHaveURL((url) => url.pathname === "/sign-in" && url.searchParams.get("reason") === "invalid");
    await expect(page.getByText("Please sign in again.", { exact: true })).toBeVisible();
    await expectSignedOut(context, page);
  });

  test("a valid session whose cookie was deleted starts a fresh one instead of signing out", async ({ page, context }) => {
    await signIn(page);
    await context.clearCookies({ name: "ss_activity" });
    await page.goto("/student/applications");
    await expect(page).toHaveURL((url) => url.pathname === "/student/applications");
    expect(await activityCookie(context)).toBeDefined();
  });
});

test.describe("session warning", () => {
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 360, height: 800 } });

  test("warns 2 minutes before the idle limit, keeps Escape from closing it, Stay signed in returns focus, and zero signs out", async ({ page }) => {
    await page.clock.install();
    await signIn(page);

    // Something to return focus to.
    const home = page.getByRole("banner").getByRole("link").first();
    await home.focus();

    const dialog = page.getByRole("dialog", { name: "You will be signed out soon" });
    await expect(dialog).toBeHidden();
    // The browser counts from a minute before the page load, so the warning is due 27 minutes after it.
    await page.clock.fastForward("27:05");
    await expect(dialog).toBeVisible();
    const stay = dialog.getByRole("button", { name: "Stay signed in" });
    await expect(stay).toBeFocused();
    await expect(dialog.getByRole("button", { name: "Sign out now" })).toBeVisible();
    await expect(dialog.getByRole("status")).toHaveText(/^You will be signed out in (2 minutes|1 minute 30 seconds)\.$/);

    // The countdown moves.
    const time = dialog.locator(".sw-time");
    const first = await time.textContent();
    await page.clock.runFor(3_000);
    await expect(time).not.toHaveText(first ?? "");

    // Accessible and no sideways scroll at 360px, with the dialog open.
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);

    // Escape does not dismiss it silently.
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    await expect(stay).toBeFocused();

    // Stay signed in: the dialog closes and focus goes back.
    await stay.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(home).toBeFocused();

    // Then nothing for the full 30 minutes: zero ends the session and goes to sign in.
    await page.clock.fastForward("28:05");
    await expect(dialog).toBeVisible();
    await page.clock.fastForward("02:00");
    await expect(page).toHaveURL((url) => url.pathname === "/sign-in" && url.search === "?reason=idle&next=%2Fstudent");
    await expect(page.getByText("You were signed out because you were inactive.")).toBeVisible();
  });
});
