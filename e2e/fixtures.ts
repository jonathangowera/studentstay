import { test as base, expect, type Browser, type Page } from "@playwright/test";
import { NO_PASSWORD_MESSAGE, PASSWORD, authFile, type E2ERole } from "./env";

/**
 * Every spec imports test and expect from here. Without E2E_PASSWORD every test is skipped with a clear message.
 */
export const test = base.extend<{ skipWithoutPassword: void }>({
  skipWithoutPassword: [
    async ({}, use) => {
      base.skip(!PASSWORD, NO_PASSWORD_MESSAGE);
      await use();
    },
    { auto: true },
  ],
});

export { expect };

/**
 * How long to wait for the address bar after a redirect or a filter change. The URL changes only once the server has
 * rendered the new page, and the dev server can take more than the usual 10 seconds while it compiles under load.
 */
export const NAVIGATION_TIMEOUT = 30_000;

/** Use a role's saved session for every test in the file or describe block. */
export function asRole(role: E2ERole) {
  test.use({ storageState: authFile(role) });
}

/** Use no session at all. */
export function signedOut() {
  test.use({ storageState: { cookies: [], origins: [] } });
}

/** A new page signed in as a role, for tests that need two people. Close its context when done. */
export async function pageAs(browser: Browser, role: E2ERole): Promise<Page> {
  const context = await browser.newContext({ storageState: authFile(role) });
  return context.newPage();
}

/** Text that means the page failed: the error boundary, a load error notice, or a not-found page. */
const ERROR_TEXT = [
  "Something went wrong. Please try again.",
  "This page could not be found.",
  "Application error: a client-side exception has occurred",
];

/**
 * Open a path and check it loaded: a 2xx response, still on that path (no redirect to sign in or no access), no
 * error text, no "We could not load" notice, and a visible h1.
 */
export async function openPage(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), `HTTP status of ${path}`).toBeLessThan(400);
  const landed = new URL(page.url());
  expect(landed.pathname, `${path} redirected to ${landed.pathname}${landed.search}`).toBe(new URL(path, page.url()).pathname);
  await expectNoErrorPage(page, path);
}

export async function expectNoErrorPage(page: Page, path = page.url()) {
  for (const text of ERROR_TEXT) {
    await expect(page.getByText(text, { exact: false }), `${path} shows "${text}"`).toHaveCount(0);
  }
  await expect(page.getByRole("alert").filter({ hasText: /could not load/i }), `${path} shows a load error`).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: /could not find/i }), `${path} is a not-found page`).toHaveCount(0);
  await expect(page.locator("h1").first(), `${path} has a visible h1`).toBeVisible();
}

/** The first listing card's details link on /listings. */
export async function firstListingPath(page: Page): Promise<string> {
  await page.goto("/listings");
  const href = await page.locator("article.lcard h2 a, article.lcard h3 a").first().getAttribute("href");
  expect(href, "the first listing card has a link").toMatch(/^\/listings\/[0-9a-f-]{36}$/);
  return href!;
}
