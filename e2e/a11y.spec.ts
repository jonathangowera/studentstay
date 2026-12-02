import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { ROLES, type E2ERole } from "./env";
import { asRole, expect, firstListingPath, signedOut, test } from "./fixtures";
import { PUBLIC_PAGES, ROLE_PAGES } from "./pages";

/**
 * Read only. Runs in both the desktop (1440px) and mobile (360px) projects, so every page is checked at both widths.
 * Fails on serious or critical axe violations (WCAG 2.0 and 2.1, levels A and AA), on more or fewer than one h1,
 * and at 360px on a page that scrolls sideways.
 */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function checkPage(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), `HTTP status of ${path}`).toBeLessThan(400);
  await page.waitForLoadState("load");
  await checkCurrent(page, path);
}

/** The checks on the page as it is now, for example after opening a closed section. */
async function checkCurrent(page: Page, path: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const blocking = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  const report = blocking.map((v) => `${v.impact} ${v.id}: ${v.help}\n    ${v.nodes.map((n) => n.target.join(" ")).join("\n    ")}`).join("\n");
  expect(blocking, `axe found serious or critical problems on ${path}:\n${report}`).toEqual([]);

  await expect(page.locator("h1"), `${path} has exactly one h1`).toHaveCount(1);

  if (test.info().project.name === "mobile") {
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(scrollWidth, `${path} scrolls sideways at ${innerWidth}px`).toBeLessThanOrEqual(innerWidth);
  }
}

test.describe("public pages", () => {
  signedOut();
  for (const path of PUBLIC_PAGES) {
    test(`${path} passes axe, has one h1, no sideways scroll`, async ({ page }) => {
      await checkPage(page, path);
    });
  }
  test("a listing page passes axe, has one h1, no sideways scroll", async ({ page }) => {
    await checkPage(page, await firstListingPath(page));
  });
  // Read only. Runs only when the first listing has photos; otherwise it shows the illustrations and there is no gallery.
  test("a listing page's photo gallery works by keyboard", async ({ page }) => {
    await page.goto(await firstListingPath(page));
    const next = page.getByRole("button", { name: "Next photo" });
    test.skip((await next.count()) === 0, "The first listing has fewer than two photos with the current demo data.");
    const counter = page.getByText(/^Photo \d+ of \d+$/);
    await expect(counter).toHaveText(/^Photo 1 of /);
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(counter).toHaveText(/^Photo 2 of /);
    await page.getByRole("button", { name: "Previous photo" }).focus();
    await page.keyboard.press("Space");
    await expect(counter).toHaveText(/^Photo 1 of /);
    await checkCurrent(page, "listing page after moving through the photos");
  });
});

for (const role of ROLES as readonly E2ERole[]) {
  test.describe(`${role} pages`, () => {
    asRole(role);
    for (const path of ROLE_PAGES[role]) {
      test(`${path} passes axe, has one h1, no sideways scroll`, async ({ page }) => {
        await checkPage(page, path);
      });
    }
  });
}

// Read only: the owner's first property, with its Add a room form, and again with Edit details open. Nothing is saved.
test.describe("owner property page", () => {
  asRole("owner");
  test("passes axe, has one h1, no sideways scroll, also with Edit details open", async ({ page }) => {
    await page.goto("/owner/listings");
    const link = page.locator('a[href^="/owner/listings/"]:not([href="/owner/listings/new"])').first();
    await link.waitFor({ state: "attached", timeout: 5_000 }).catch(() => {});
    test.skip((await link.count()) === 0, "rachael has no property to open with the current demo data.");
    const path = (await link.getAttribute("href")) ?? "";
    await checkPage(page, path);
    // The Photos section: the upload form, or the note that the property already has 10 photos. Nothing is uploaded.
    await expect(page.getByRole("heading", { name: "Photos", level: 2 })).toBeVisible();
    const upload = page.getByLabel("Photo", { exact: true });
    if (await upload.count()) {
      await expect(upload).toHaveAttribute("type", "file");
      await expect(page.getByLabel("Caption (optional)")).toBeVisible();
      await expect(page.getByRole("button", { name: "Upload photo" })).toBeVisible();
    } else {
      await expect(page.getByText("the most allowed. Delete one to add another.")).toBeVisible();
    }
    await page.getByText("Edit details", { exact: true }).click();
    await expect(page.getByRole("button", { name: "Save details" })).toBeVisible();
    await checkCurrent(page, `${path} with Edit details open`);
  });
});
